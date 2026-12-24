import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodeListSearchResult,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import {
	account,
	api,
	download,
	many,
	page,
	readJob,
	waitForJob,
	type Resource,
	type Detail,
} from './api';
import { media, numberIn, SafeError, uuid, videoBody } from './input';
import { properties, models, customStatuses } from './properties';

function createBody(ctx: IExecuteFunctions, i: number, resource: Resource) {
	if (resource === 'avatar') {
		const name = ctx.getNodeParameter('name', i, '') as string;
		return { imageUrl: media(ctx.getNodeParameter('imageUrl', i)), ...(name ? { name } : {}) };
	}
	const id = ctx.getNodeParameter('avatarId', i, undefined, { extractValue: true });
	const source = ctx.getNodeParameter('source', i);
	const input =
		source === 'script'
			? {
					...(ctx.getNodeParameter('scriptOptions', i, {}) as IDataObject),
					text: ctx.getNodeParameter('text', i) as string,
					voiceId: ctx.getNodeParameter('voiceId', i) as string,
				}
			: { audioUrl: ctx.getNodeParameter('audioUrl', i) as string };
	return videoBody(id, source, input, ctx.getNodeParameter('options', i, {}) as IDataObject);
}

async function result(
	ctx: IExecuteFunctions,
	detail: Detail,
	withFile: boolean,
): Promise<INodeExecutionData> {
	// Never persist a bearer link in execution output.
	const json: IDataObject = { job: detail.job };
	if (detail.videoUrlExpiresAt) json.videoUrlExpiresAt = detail.videoUrlExpiresAt;
	if (detail.hevcVideoUrlExpiresAt) json.hevcVideoUrlExpiresAt = detail.hevcVideoUrlExpiresAt;
	return withFile ? { json, binary: { data: await download(ctx, detail) } } : { json };
}

function selected(ctx: IExecuteFunctions, i: number, key: string, options: { value: string }[]) {
	const values = ctx.getNodeParameter(key, i, []) as string[];
	if (
		!Array.isArray(values) ||
		values.some((value) => !options.some((option) => option.value === value))
	)
		throw new NodeOperationError(
			ctx.getNode(),
			key === 'statuses' ? 'Select valid custom avatar statuses.' : 'Select valid avatar models.',
		);
	return values;
}

async function run(ctx: IExecuteFunctions, i: number): Promise<INodeExecutionData[]> {
	const resource = ctx.getNodeParameter('resource', i) as Resource | 'account';
	const op = ctx.getNodeParameter('operation', i);
	if (resource === 'account') {
		if (op !== 'getCredits' && op !== 'getSubscription')
			throw new NodeOperationError(ctx.getNode(), 'Select a valid account operation.');
		return [{ json: await account(ctx, op) }];
	}
	if (resource !== 'avatar' && resource !== 'video')
		throw new NodeOperationError(ctx.getNode(), 'Select a valid resource.');
	if (
		op === 'getMany' ||
		op === 'getManyJobs' ||
		(resource === 'avatar' && (op === 'getManyPublic' || op === 'getManyCustom'))
	) {
		const limit = ctx.getNodeParameter('returnAll', i, false)
			? Infinity
			: numberIn(ctx.getNodeParameter('limit', i, 50), 1, Number.MAX_SAFE_INTEGER, true);
		let rows: IDataObject[];
		if (op === 'getManyCustom') {
			const statuses = selected(ctx, i, 'statuses', customStatuses);
			rows = await many(ctx, '/custom-avatars', limit, { statuses });
		} else if (op === 'getManyPublic') {
			const avatarModels = selected(ctx, i, 'avatarModels', models);
			const exclusions = (ctx.getNodeParameter('excludeAvatarIds', i, '') as string).trim();
			const excludeAvatarIds = exclusions
				? exclusions.split(',').map((value) => uuid(value.trim()))
				: [];
			rows = await many(ctx, '/public-avatars', limit, { avatarModels, excludeAvatarIds });
		} else {
			const statuses =
				op === 'getManyJobs' ? (ctx.getNodeParameter('statuses', i, []) as string[]) : [];
			if (
				statuses.some(
					(status) =>
						![
							'queued',
							'processing',
							'succeeded',
							'failed',
							...(resource === 'video' ? ['expired'] : []),
						].includes(status),
				)
			)
				throw new NodeOperationError(ctx.getNode(), 'Select valid job statuses.');
			rows = await many(ctx, op === 'getMany' ? '/avatars' : '/' + resource + '-jobs', limit, {
				statuses,
			});
		}
		return rows.map((json) => ({ json }));
	}
	if (op === 'get' && resource === 'avatar')
		return [
			{ json: await api<IDataObject>(ctx, '/avatars/' + uuid(ctx.getNodeParameter('id', i))) },
		];
	if (op === 'getJob' || (op === 'download' && resource === 'video')) {
		const detail = await readJob(ctx, resource, uuid(ctx.getNodeParameter('jobId', i)));
		return [await result(ctx, detail, op === 'download')];
	}
	if (op !== 'create') throw new NodeOperationError(ctx.getNode(), 'Select a valid operation.');
	const wait = ctx.getNodeParameter('wait', i, false);
	const seconds = wait ? numberIn(ctx.getNodeParameter('timeout', i, 600), 1, 3600, true) : 0;
	const withFile = Boolean(
		wait && resource === 'video' && ctx.getNodeParameter('download', i, false),
	);
	const created = await api<IDataObject>(
		ctx,
		resource === 'avatar' ? '/avatars' : '/videos',
		createBody(ctx, i, resource),
	);
	const id = uuid(created.jobId);
	if (!wait) return [{ json: created }];
	try {
		if (created.status === 'failed' || created.status === 'expired')
			throw new NodeOperationError(ctx.getNode(), 'The job ' + created.status + '.');
		const detail =
			created.status === 'succeeded'
				? await readJob(ctx, resource, id, Date.now() + seconds * 1000)
				: await waitForJob(ctx, resource, id, seconds);
		return [await result(ctx, detail, withFile)];
	} catch (error) {
		throw new NodeOperationError(
			ctx.getNode(),
			'Job ' +
				id +
				': ' +
				(error instanceof SafeError || error instanceof NodeOperationError
					? error.message
					: 'Read the existing job to check its status.'),
		);
	}
}

export class Spatius implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Spatius',
		name: 'spatius',
		icon: { light: 'file:spatius.svg', dark: 'file:spatius.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Create avatars and videos, track jobs, and download MP4 files',
		defaults: { name: 'Spatius' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'spatiusApi', required: true }],
		properties,
	};
	methods = {
		listSearch: {
			async getAvatars(
				this: ILoadOptionsFunctions,
				_filter?: string,
				paginationToken?: string,
			): Promise<INodeListSearchResult> {
				const { rows, next } = await page(this, '/avatars', 99, paginationToken);
				return {
					results: rows.map((row) => ({ name: String(row.name || row.id), value: uuid(row.id) })),
					paginationToken: next,
				};
			},
		},
	};
	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const output: INodeExecutionData[] = [];
		const items = this.getInputData();
		for (let i = 0; i < items.length; i++) {
			try {
				for (const item of await run(this, i)) output.push({ ...item, pairedItem: { item: i } });
			} catch (error) {
				const message =
					error instanceof SafeError ||
					error instanceof NodeApiError ||
					error instanceof NodeOperationError
						? error.message
						: 'Could not process this item. Check its parameters and credentials.';
				if (this.continueOnFail())
					output.push({ json: { error: message }, pairedItem: { item: i } });
				else if (error instanceof NodeApiError)
					throw new NodeApiError(this.getNode(), {}, { message, itemIndex: i });
				else throw new NodeOperationError(this.getNode(), message, { itemIndex: i });
			}
		}
		return [output];
	}
}
