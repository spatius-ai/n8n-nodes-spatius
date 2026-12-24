import type { IDataObject, IExecuteFunctions, ILoadOptionsFunctions } from 'n8n-workflow';
import { NodeApiError, NodeOperationError, sleep } from 'n8n-workflow';
import { baseURL, userAgent } from './version';
import { media, SafeError, uuid } from './input';

type Context = IExecuteFunctions | ILoadOptionsFunctions;
export type Resource = 'video' | 'avatar';
interface Page {
	jobs?: IDataObject[];
	avatars?: IDataObject[];
	publicAvatars?: IDataObject[];
	pagination?: { nextPageToken?: string };
}
export interface Detail extends IDataObject {
	job: IDataObject;
	videoUrl?: string;
	videoUrlExpiresAt?: string;
	hevcVideoUrl?: string;
	hevcVideoUrlExpiresAt?: string;
}

function remaining(deadline: number) {
	const ms = deadline - Date.now();
	if (ms <= 0)
		throw new SafeError('Polling timed out. Check the existing job before resubmitting.');
	return ms;
}

export async function pause(ms: number, deadline: number) {
	await sleep(Math.min(ms, remaining(deadline)));
	remaining(deadline);
}

export async function api<T>(
	ctx: Context,
	path: string,
	body?: IDataObject,
	deadline = Infinity,
): Promise<T> {
	const method = body ? 'POST' : 'GET';
	for (let attempt = 0; ; attempt++) {
		const timeout = Math.min(30000, remaining(deadline));
		const request = ctx.helpers.httpRequestWithAuthentication
			.call(ctx, 'spatiusApi', {
				url: baseURL + path,
				method,
				body,
				headers: { 'User-Agent': userAgent },
				json: true,
				disableFollowRedirect: true,
				timeout,
				ignoreHttpStatusErrors: true,
				returnFullResponse: true,
			})
			.catch(() => ({ statusCode: 0 }));
		// The transport timeout alone may reset on slow responses. Bound the entire poll.
		const timer = new AbortController();
		const response = await Promise.race([
			request,
			sleep(timeout, timer.signal).then(() => ({ statusCode: 0 })),
		]).finally(() => timer.abort());
		remaining(deadline);
		const status = Number(response.statusCode);
		if (status >= 200 && status < 300 && response.body && typeof response.body === 'object')
			return response.body as T;
		if (!body && attempt < 2 && [0, 429, 500, 502, 503, 504].includes(status)) {
			const delay = Number(response.headers?.['retry-after']);
			if (delay > 30) throw new SafeError('Rate limit reached. Try reading the job later.');
			await pause(
				Math.max(1000 * 2 ** attempt, Number.isFinite(delay) ? delay * 1000 : 0),
				deadline,
			);
			continue;
		}
		const reason =
			status === 409
				? 'Request ID conflicts with an earlier submission. Check the original body.'
				: status === 401 || status === 403
					? 'Check the App ID, API key and access permissions.'
					: body
						? 'Check existing jobs before resubmitting.'
						: 'Check the requested resource and retry later.';
		throw new NodeApiError(
			ctx.getNode(),
			{},
			{
				message:
					'Spatius request failed' + (status ? ' (HTTP ' + status + ')' : '') + '. ' + reason,
			},
		);
	}
}

function integerString(value: unknown) {
	return typeof value === 'string' && /^-?[0-9]+$/.test(value);
}

export async function account(ctx: Context, operation: 'getCredits' | 'getSubscription') {
	if (operation === 'getCredits') {
		const { balance } = await api<{ balance: IDataObject }>(ctx, '/credits');
		if (
			typeof balance?.isUnlimited !== 'boolean' ||
			(!balance.isUnlimited && !integerString(balance.availableCredits))
		)
			throw new SafeError('Invalid credit balance response.');
		return { balance };
	}
	const { subscription } = await api<{ subscription: IDataObject }>(ctx, '/subscription');
	const limits = subscription?.entitlements as IDataObject | undefined;
	if (
		typeof subscription?.planName !== 'string' ||
		typeof subscription.billingPeriod !== 'string' ||
		typeof subscription.status !== 'string' ||
		!integerString(limits?.monthlyCredits) ||
		typeof limits?.isUnlimited !== 'boolean' ||
		!Number.isInteger(limits.maxConcurrentConnections) ||
		!Number.isInteger(limits.maxSessionDurationMinutes)
	)
		throw new SafeError('Invalid subscription response.');
	return { subscription };
}

function isCatalog(path: string) {
	return path === '/custom-avatars' || path === '/public-avatars';
}

export async function page(
	ctx: Context,
	path: string,
	size: number,
	token?: string,
	filters: Record<string, string[]> = {},
) {
	const params = new URLSearchParams({ 'pagination.pageSize': String(size) });
	if (token) params.set('pagination.pageToken', token);
	for (const [name, values] of Object.entries(filters))
		for (const value of values) params.append(name, value);
	const data = await api<Page>(ctx, path + '?' + params.toString());
	const rows =
		path === '/public-avatars'
			? data.publicAvatars
			: path === '/avatars' || path === '/custom-avatars'
				? data.avatars
				: data.jobs;
	if (
		isCatalog(path) &&
		(!Array.isArray(rows) ||
			rows.some((row) => !row || typeof row !== 'object' || Array.isArray(row)))
	)
		throw new SafeError('Invalid avatar list response.');
	return {
		rows: rows ?? [],
		next: data.pagination?.nextPageToken || undefined,
	};
}

export async function many(
	ctx: Context,
	path: string,
	limit: number,
	filters: Record<string, string[]>,
) {
	const out: IDataObject[] = [];
	const seen = new Set<string>();
	const size = Math.min(isCatalog(path) ? 100 : 99, limit);
	let token: string | undefined;
	do {
		const { rows, next } = await page(ctx, path, size, token, filters);
		out.push(...rows.slice(0, limit - out.length));
		if (!next || out.length >= limit) break;
		if (seen.has(next)) throw new SafeError('The service repeated a page token.');
		seen.add(next);
		token = next;
	} while (token);
	return out;
}

export async function readJob(ctx: Context, resource: Resource, id: string, deadline?: number) {
	const detail = await api<Detail>(ctx, '/' + resource + '-jobs/' + uuid(id), undefined, deadline);
	if (
		detail.job?.id !== id ||
		!['queued', 'processing', 'succeeded', 'expired', 'failed'].includes(String(detail.job.status))
	)
		throw new SafeError('Unexpected job response.');
	return detail;
}

export async function waitForJob(
	ctx: IExecuteFunctions,
	resource: Resource,
	id: string,
	seconds: number,
) {
	const deadline = Date.now() + seconds * 1000;
	const interval = resource === 'video' ? 15000 : 5000;
	for (;;) {
		if (ctx.getExecutionCancelSignal()?.aborted) throw new SafeError('Polling cancelled.');
		await pause(interval, deadline);
		if (ctx.getExecutionCancelSignal()?.aborted) throw new SafeError('Polling cancelled.');
		const detail = await readJob(ctx, resource, id, deadline);
		if (detail.job.status === 'succeeded') return detail;
		if (detail.job.status === 'failed' || detail.job.status === 'expired')
			throw new SafeError('The job ' + detail.job.status + '. Check Get Job before resubmitting.');
	}
}

export async function download(ctx: IExecuteFunctions, detail: Detail) {
	// Transparent jobs provide two independently expiring links. An expired HEVC
	// link must never cause a silent fallback to the primary WebM.
	const { hevcVideoUrl, hevcVideoUrlExpiresAt, videoUrl, videoUrlExpiresAt } = detail;
	const selected = hevcVideoUrl || videoUrl;
	const expiresAt = hevcVideoUrl ? hevcVideoUrlExpiresAt : videoUrlExpiresAt;
	if (detail.job.status !== 'succeeded' || !selected)
		throw new SafeError('A completed video with an active download link is required.');
	const url = media(selected, true);
	if (expiresAt !== undefined && !(Date.parse(expiresAt) > Date.now()))
		throw new SafeError('Download link expired. Read the job again.');
	const webmMessage =
		'The file is WebM. No usable MP4 was returned. Check the HEVC output for this job.';
	if (/\.webm$/i.test(new URL(url).pathname)) throw new SafeError(webmMessage);
	let webm = false;
	try {
		const result = await ctx.helpers.httpRequest({
			method: 'GET',
			url,
			headers: { 'User-Agent': userAgent },
			disableFollowRedirect: true,
			maxRedirects: 0,
			encoding: 'arraybuffer',
			returnFullResponse: true,
			timeout: 120000,
		});
		const file = result.body;
		webm =
			/^video\/webm\b/i.test(String(result.headers?.['content-type'] ?? '')) ||
			(Buffer.isBuffer(file) && file.length >= 4 && file.readUInt32BE(0) === 0x1a45dfa3);
		if (
			webm ||
			result.statusCode !== 200 ||
			!Buffer.isBuffer(file) ||
			file.length < 16 ||
			file.toString('ascii', 4, 8) !== 'ftyp'
		)
			throw new SafeError('Invalid MP4.');
		return await ctx.helpers.prepareBinaryData(file, uuid(detail.job.id) + '.mp4', 'video/mp4');
	} catch {
		throw new NodeOperationError(
			ctx.getNode(),
			webm ? webmMessage : 'MP4 download failed. Retry Video → Download with the existing job ID.',
		);
	}
}
