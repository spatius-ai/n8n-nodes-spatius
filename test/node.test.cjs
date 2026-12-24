const test = require('node:test');
const assert = require('node:assert/strict');
const { Spatius } = require('../dist/nodes/Spatius/Spatius.node');
const { SpatiusApi } = require('../dist/credentials/SpatiusApi.credentials');
const { videoBody, media } = require('../dist/nodes/Spatius/input');
const { readJob, many, download } = require('../dist/nodes/Spatius/api');
const pkg = require('../package.json');
const ua = 'n8n-nodes-spatius/' + pkg.version;
const id = '11111111-2222-4444-8888-111111111111';
const node = new Spatius();
const script = { text: 'hello', voiceId: 'demo' };
const create = {
	resource: 'video',
	operation: 'create',
	avatarId: id,
	source: 'script',
	...script,
};
function harness(items, fn, keep = false) {
	const calls = [];
	const ctx = {
		getInputData: () => items,
		getNode: () => ({ name: 'Spatius', type: 'spatius', parameters: {} }),
		continueOnFail: () => keep,
		getNodeParameter: (key, i, fallback) => items[i][key] ?? fallback,
		getExecutionCancelSignal: () => undefined,
		helpers: {
			httpRequestWithAuthentication: async (auth, opts) => {
				calls.push({ auth, ...opts });
				return fn(opts, calls.length);
			},
		},
	};
	return { ctx, calls, run: async () => (await node.execute.call(ctx))[0] };
}
test('manifest, UI, authentication and version match', () => {
	const c = new SpatiusApi();
	assert.deepEqual(pkg.dependencies, {});
	assert.deepEqual(pkg.author, { name: 'Spatius', email: 'yuhang@spatius.ai' });
	assert(node.description.usableAsTool);
	assert.equal(node.description.properties.find((p) => p.name === 'wait').default, false);
	assert.equal(c.test.request.headers['User-Agent'], ua);
	assert.equal(
		c.test.request.baseURL + c.test.request.url,
		'https://console.spatius.ai/v1/open/avatars',
	);
	assert.deepEqual(c.test.request.qs, { 'pagination.pageSize': 1 });
	assert(c.test.request.disableFollowRedirect);
	assert.deepEqual(Object.keys(c.authenticate.properties.headers).sort(), [
		'User-Agent',
		'X-API-Key',
		'X-App-ID',
	]);
	assert.equal(c.properties.find((p) => p.name === 'appId').typeOptions?.password, undefined);
	assert.equal(c.properties.find((p) => p.name === 'apiKey').typeOptions.password, true);
});
test('construct script, preserve explicit zero and omitted dimensions', () => {
	const request = videoBody(
		id,
		'script',
		{ ...script, language: 'en', speed: 1.2 },
		{
			requestId: id,
			x: 0,
			y: 0,
			leadInSeconds: 0,
			leadOutSeconds: 0,
			avatarScale: 0.2,
			width: 1280,
			backgroundUrl: 'https://example.org/bg.png',
		},
	);
	assert.deepEqual(request, {
		avatarId: id,
		script: { ...script, language: 'en', speed: 1.2 },
		requestId: id,
		backgroundUrl: 'https://example.org/bg.png',
		video: {
			avatarPosition: { x: 0, y: 0 },
			leadInSeconds: 0,
			leadOutSeconds: 0,
			avatarScale: 0.2,
			width: 1280,
		},
	});
});
test('reject mutually present or missing sources and invalid settings', () => {
	const audioUrl = 'https://example.org/audio.wav';
	for (const source of ['audioUrl', 'script']) {
		assert.throws(() => videoBody(id, source, { ...script, audioUrl }, {}));
		assert.throws(() => videoBody(id, source, {}, {}));
	}
	for (const opt of [
		{ width: 65 },
		{ width: 1920, height: 1920 },
		{ leadOutSeconds: NaN },
		{ avatarScale: 0 },
		{ requestId: 'bad' },
		{ y: -1 },
	])
		assert.throws(() => videoBody(id, 'script', script, opt));
	assert.deepEqual(videoBody(id, 'audioUrl', { audioUrl }, {}), { avatarId: id, audioUrl });
});
test('immediate create and input pairing, safe continue on failure', async () => {
	const { calls, run } = harness(
		[create, { ...create, avatarId: 'bad' }, create],
		() => ({ statusCode: 200, body: { jobId: id, status: 'queued' } }),
		true,
	);
	const rows = await run();
	assert.equal(calls.length, 2);
	assert.deepEqual(
		rows.map((r) => r.pairedItem.item),
		[0, 1, 2],
	);
	assert.match(rows[1].json.error, /UUID/);
	assert.equal(calls[0].headers['User-Agent'], ua);
	assert.equal(calls[0].auth, 'spatiusApi');
	assert.equal(calls[0].method, 'POST');
	assert(calls[0].disableFollowRedirect);
});
test('repeat query filters and preserve opaque token and page size', async () => {
	const { ctx, calls } = harness([], (_opts, n) => ({
		statusCode: 200,
		body: { jobs: [{ id: n }, { id: n }], pagination: { nextPageToken: 'a+b=/%' } },
	}));
	assert.equal((await many(ctx, '/video-jobs', 3, ['queued', 'processing'])).length, 3);
	for (const [i, call] of calls.entries()) {
		const query = new URL(call.url).searchParams;
		assert.deepEqual(query.getAll('statuses'), ['queued', 'processing']);
		assert.equal(query.get('pagination.pageSize'), '3');
		assert.equal(query.get('pagination.pageToken'), i ? 'a+b=/%' : null);
	}
	await assert.rejects(many(ctx, '/avatars', Infinity, []), /repeated/);
});
test('read retries transient failures and caps attempts', async () => {
	const { ctx, calls } = harness([], (_o, n) =>
		n === 1 ? { statusCode: 503 } : { statusCode: 200, body: { job: { id, status: 'queued' } } },
	);
	assert.equal((await readJob(ctx, 'video', id)).job.id, id);
	assert.equal(calls.length, 2);
});
test('do not retry ambiguous writes or expose upstream errors', async () => {
	for (const status of [409, 429, 503, 0]) {
		const { calls, run } = harness(
			[create],
			() => {
				if (!status) throw Error('private');
				return { statusCode: status, body: { message: 'private' } };
			},
			true,
		);
		const [row] = await run();
		assert.equal(calls.length, 1);
		assert(row.json.error);
		assert(!row.json.error.includes('private'));
	}
});
test('hard deadline bounds a stalled poll', async () => {
	const { ctx } = harness([], () => new Promise(() => {}));
	await assert.rejects(readJob(ctx, 'video', id, Date.now() + 60), /timed out/);
});
test('timeout returns the submitted ID and never submits twice', async () => {
	const { calls, run } = harness(
		[{ ...create, wait: true, timeout: 1 }],
		() => ({ statusCode: 200, body: { jobId: id, status: 'queued' } }),
		true,
	);
	const [row] = await run();
	assert(row.json.error.includes(id));
	assert.match(row.json.error, /timed out/);
	assert.equal(calls.length, 1);
});
test('terminal states fail without downloading or re-creating', async () => {
	for (const status of ['expired', 'failed']) {
		const { calls, run } = harness([{ ...create, wait: true, download: true }], () => ({
			statusCode: 200,
			body: { jobId: id, status },
		}));
		await assert.rejects(run(), new RegExp(status));
		assert.equal(calls.length, 1);
	}
});
test('deny unsafe downloads, redirects, expired links and non-MP4 data', async () => {
	for (const url of [
		'http://example.org',
		'https://localhost',
		'https://127.1',
		'https://[::1]',
		'https://0x7f000001',
		'https://host.internal',
		'https://example.org:8000',
		'https://a@host.org',
		'file:///x',
		'bad',
	])
		assert.throws(() => media(url, true));
	const { ctx } = harness([], () => {});
	const detail = { job: { id, status: 'succeeded' }, videoUrl: 'https://example.org/file.mp4' };
	await assert.rejects(download(ctx, { ...detail, videoUrlExpiresAt: '2025-01-01' }), /expired/);
	for (const statusCode of [200, 302]) {
		let opts;
		ctx.helpers.httpRequest = async (o) => {
			opts = o;
			return { statusCode, body: Buffer.from('<html>bad</html>') };
		};
		await assert.rejects(download(ctx, detail), /download failed/);
		assert.deepEqual(opts.headers, { 'User-Agent': ua });
		assert(opts.disableFollowRedirect);
	}
});

test('examples are inactive and contain no credential references', () => {
	for (const name of ['list-avatars', 'create-video']) {
		const example = require('../examples/' + name + '.json');
		assert.equal(example.active, false);
		assert.equal(example.nodes[1].type, pkg.name + '.spatius');
		assert(!example.nodes.some((n) => n.credentials));
	}
});

test('polling detects failed and expired jobs, including after processing', async (t) => {
	t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 });
	for (const status of ['failed', 'expired']) {
		const { calls, run } = harness(
			[{ ...create, wait: true, download: true }],
			(_o, n) => ({
				statusCode: 200,
				body:
					n === 1
						? { jobId: id, status: 'queued' }
						: { job: { id, status: n === 2 ? 'processing' : status } },
			}),
			true,
		);
		const running = run();
		const flush = () => new Promise((resolve) => setImmediate(resolve));
		await flush();
		t.mock.timers.tick(14999);
		await flush();
		assert.equal(calls.length, 1);
		t.mock.timers.tick(1);
		await flush();
		assert.equal(calls.length, 2);
		t.mock.timers.tick(15000);
		const [item] = await running;
		assert.match(item.json.error, new RegExp(status));
		assert.equal(calls.length, 3);
	}
});

const primary = 'https://media.example.org/primary';
const alternate = 'https://media.example.org/alternate';
const validUntil = '2099-01-01T00:00:00Z';
const expired = '2020-01-01T00:00:00Z';
const single = {
	job: { id, status: 'succeeded' },
	videoUrl: primary,
	videoUrlExpiresAt: validUntil,
};
const dual = { ...single, hevcVideoUrl: alternate, hevcVideoUrlExpiresAt: validUntil };
const mp4 = Buffer.from('000000146674797069736f6d0000020069736f6d', 'hex');

test('download refreshes details and pairs the selected URL with its own expiry', async () => {
	for (const [body, expected] of [
		[single, primary],
		[{ ...dual, videoUrlExpiresAt: expired }, alternate],
	]) {
		const { ctx, run, calls } = harness(
			[{ resource: 'video', operation: 'download', jobId: id }],
			() => ({ statusCode: 200, body }),
		);
		let downloads = 0;
		ctx.helpers.httpRequest = async (opts) => {
			downloads++;
			assert.equal(opts.url, expected);
			assert.deepEqual(opts.headers, { 'User-Agent': ua });
			assert(opts.disableFollowRedirect && opts.maxRedirects === 0);
			return { statusCode: 200, body: mp4 };
		};
		ctx.helpers.prepareBinaryData = async (data, fileName, mimeType) => ({
			fileName,
			mimeType,
			data: data.toString('base64'),
		});
		const [entry] = await run();
		assert.equal(calls.length, 1);
		assert.equal(calls[0].url, 'https://console.spatius.ai/v1/open/video-jobs/' + id);
		assert.equal(downloads, 1);
		assert.equal(entry.binary.data.mimeType, 'video/mp4');
		assert.equal(entry.json.videoUrlExpiresAt, body.videoUrlExpiresAt);
		assert.equal(entry.json.hevcVideoUrlExpiresAt, body.hevcVideoUrlExpiresAt);
		assert(!JSON.stringify(entry).includes('media.example.org'));
	}
});
test('never fall back to WebM on expired or invalid HEVC links', async () => {
	const { ctx } = harness([], () => {});
	let fetched = false;
	ctx.helpers.httpRequest = async () => {
		fetched = true;
	};
	for (const body of [
		{ ...single, videoUrlExpiresAt: expired },
		{ ...dual, hevcVideoUrlExpiresAt: expired },
		{ ...dual, hevcVideoUrlExpiresAt: 'invalid' },
	]) {
		await assert.rejects(download(ctx, body), /expired/);
	}
	await assert.rejects(
		download(ctx, { ...dual, hevcVideoUrl: 'http://localhost/file.mp4' }),
		/Invalid/,
	);
	assert(!fetched);
});
test('reject WebM-only and disguised WebM without exposing download URLs', async () => {
	const { ctx } = harness([], () => {});
	const webm = Buffer.from('1a45dfa366747970000000000000000000000000', 'hex');
	for (const [url, mime, data] of [
		[primary + '.webm', 'video/webm', webm],
		[primary + '.mp4', 'video/mp4', webm],
		[primary, 'video/webm', mp4],
	]) {
		ctx.helpers.httpRequest = async () => ({
			statusCode: 200,
			headers: { 'content-type': mime },
			body: data,
		});
		await assert.rejects(
			download(ctx, { ...single, videoUrl: url }),
			(e) => /WebM/.test(e.message) && !JSON.stringify(e).includes('media.example.org'),
		);
	}
});
test('redact upstream errors for both links and keep only expiry metadata', async () => {
	const { ctx, run } = harness(
		[
			{ resource: 'video', operation: 'getJob', jobId: id },
			{ resource: 'video', operation: 'download', jobId: id },
		],
		() => ({ statusCode: 200, body: dual }),
		true,
	);
	ctx.helpers.httpRequest = async () => {
		throw Error(primary + ' ' + alternate + ' sensitive-sentinel');
	};
	const items = await run();
	assert.equal(items[0].json.hevcVideoUrlExpiresAt, validUntil);
	assert.match(items[1].json.error, /download failed/);
	assert(!/media\.example\.org|sensitive-sentinel/.test(JSON.stringify(items)));
});
test('removed presentation fields are absent from the UI and never sent', () => {
	const opts = node.description.properties
		.find((p) => p.name === 'options')
		.options.map((o) => o.name);
	assert(
		!opts.includes('fit') && !opts.includes('backgroundColor') && opts.includes('backgroundFit'),
	);
	const body = videoBody(id, 'script', script, {
		fit: 'crop',
		backgroundColor: '#000000',
		backgroundUrl: 'https://example.org/image.jpg',
		backgroundFit: 'contain',
	});
	assert.deepEqual(body.video, { backgroundFit: 'contain' });
});
