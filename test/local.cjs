// Run with a dedicated, disposable n8n installation. Never contact an existing instance.
const fs = require('node:fs'),
	path = require('node:path'),
	os = require('node:os');
const { spawn, execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spatius-test-'));
const [cli, tar] = process.argv.slice(2).map((p) => path.resolve(p));
const target = path.join(root, '.n8n/nodes/node_modules/@spatius/n8n-nodes-spatius');
fs.mkdirSync(target, { recursive: true });
execFileSync('tar', ['xzf', tar, '--strip-components=1', '-C', target]);
execFileSync('ffmpeg', [
	'-loglevel',
	'error',
	'-f',
	'lavfi',
	'-i',
	'color=navy:s=320x180:r=24',
	'-t',
	'1',
	'-c:v',
	'libx264',
	path.join(root, 'fixture.mp4'),
]);
execFileSync('ffmpeg', [
	'-loglevel',
	'error',
	'-f',
	'lavfi',
	'-i',
	'color=teal:s=320x180:r=24',
	'-t',
	'1',
	'-c:v',
	'libx265',
	'-x265-params',
	'log-level=error:pools=1',
	'-tag:v',
	'hvc1',
	path.join(root, 'transparent.mp4'),
]);
const packed = JSON.parse(fs.readFileSync(path.join(target, 'package.json')));
assert.deepEqual(packed, require('../package.json'));
assert.deepEqual(packed.author, { name: 'Spatius', email: 'yuhang@spatius.ai' });
assert.deepEqual(packed.dependencies, {});
console.log('Tarball manifest and author OK');
const port = 20000 + Math.floor(Math.random() * 15000);
const base = 'http://127.0.0.1:' + port;
const env = {
	HOME: root,
	PATH: process.env.PATH,
	TMPDIR: root,
	NODE_PATH: process.env.NODE_PATH,
	N8N_USER_FOLDER: root,
	N8N_HOST: '127.0.0.1',
	N8N_LISTEN_ADDRESS: '127.0.0.1',
	N8N_PORT: String(port),
	N8N_RUNNERS_BROKER_PORT: String(port + 1),
	N8N_DIAGNOSTICS_ENABLED: 'false',
	N8N_VERSION_NOTIFICATIONS_ENABLED: 'false',
	N8N_TEMPLATES_ENABLED: 'false',
	N8N_PERSONALIZATION_ENABLED: 'false',
	N8N_SECURE_COOKIE: 'false',
	N8N_COMMUNITY_PACKAGES_ENABLED: 'true',
	N8N_LICENSE_AUTO_RENEW_ENABLED: 'false',
	N8N_LOG_LEVEL: 'info',
};
const args = ['-r', path.join(__dirname, 'mock.cjs'), cli];
const events = () =>
	fs.existsSync(root + '/events')
		? fs
				.readFileSync(root + '/events', 'utf8')
				.trim()
				.split('\n')
		: [];
let cookie = '';
async function post(route, data) {
	const res = await fetch(base + '/rest/' + route, {
		method: 'POST',
		headers: { cookie, 'Content-Type': 'application/json', origin: base },
		body: JSON.stringify(data),
	});
	const session = res.headers.get('set-cookie');
	if (session) cookie = session.split(';')[0];
	const out = await res.json();
	if (!res.ok) throw Error(route + ' HTTP ' + res.status + ' ' + String(out.message).slice(0, 100));
	return out.data;
}
async function main() {
	const probePort = require('node:net').createServer();
	await new Promise((resolve, reject) =>
		probePort.once('error', reject).listen(port, '127.0.0.1', resolve),
	);
	await new Promise((resolve) => probePort.close(resolve));
	const server = spawn(process.execPath, [...args, 'start'], {
		env,
		cwd: root,
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	let log = '';
	for (const stream of [server.stdout, server.stderr]) stream.on('data', (data) => (log += data));
	let wf;
	try {
		let ready = false;
		for (let i = 0; i < 140; i++) {
			if (server.exitCode !== null) throw Error('Startup failed ' + log.slice(-700));
			if ((await fetch(base + '/healthz/readiness').catch(() => null))?.ok) {
				ready = true;
				break;
			}
			await delay(500);
		}
		assert(ready && server.exitCode === null, 'Isolated server failed to start');
		await post('owner/setup', {
			email: 'local@example.org',
			firstName: 'Local',
			lastName: 'Fixture',
			password: randomUUID() + 'Ab3',
		});
		const cred = await post('credentials', {
			name: 'Fixture',
			type: 'spatiusApi',
			data: { appId: 'fixture-app', apiKey: 'fixture-key' },
		});
		const ref = { id: cred.id, name: cred.name };
		const credentials = { spatiusApi: ref };
		const tested = await post('credentials/test', {
			credentials: {
				...ref,
				type: 'spatiusApi',
				data: { appId: 'fixture-app', apiKey: 'fixture-key' },
			},
		});
		assert.equal(tested.status, 'OK', 'credential test ' + tested.status + ' ' + tested.message);
		const type = '@spatius/n8n-nodes-spatius.spatius';
		const video = {
			resource: 'video',
			operation: 'create',
			source: 'script',
			text: 'Hello',
			voiceId: 'fixture',
		};
		const found = await post('dynamic-node-parameters/resource-locator-results', {
			path: 'avatarId',
			methodName: 'getAvatars',
			currentNodeParameters: video,
			nodeTypeAndVersion: { name: type, version: 1 },
			credentials,
			projectId: cred.homeProject?.id,
		});
		assert.equal(found.results[0].name, 'Fixture');
		const avatarId = { __rl: true, mode: 'list', value: found.results[0].value };
		const nodes = [
			{ type: 'n8n-nodes-base.manualTrigger', name: 'Start', parameters: {} },
			{
				type,
				name: 'Public',
				credentials,
				parameters: {
					resource: 'avatar',
					operation: 'getManyPublic',
					avatarModels: ['prism', 'spectrum'],
					returnAll: false,
					limit: 1,
				},
			},
			{
				type,
				name: 'Custom',
				credentials,
				parameters: {
					resource: 'avatar',
					operation: 'getManyCustom',
					statuses: ['CUSTOM_AVATAR_STATUS_SUCCESS'],
					returnAll: false,
					limit: 1,
				},
			},
			{
				type,
				name: 'Credits',
				credentials,
				parameters: { resource: 'account', operation: 'getCredits' },
			},
			{
				type,
				name: 'Subscription',
				credentials,
				parameters: { resource: 'account', operation: 'getSubscription' },
			},
			{ type, name: 'Immediate', credentials, parameters: { ...video, avatarId, wait: false } },
			{
				type,
				name: 'Standalone',
				credentials,
				parameters: { resource: 'video', operation: 'download', jobId: '={{ $json.jobId }}' },
			},
			{
				type,
				name: 'Read',
				credentials,
				parameters: { resource: 'video', operation: 'getJob', jobId: '={{ $json.job.id }}' },
			},
			{
				type,
				name: 'Avatars',
				credentials,
				parameters: { resource: 'avatar', operation: 'getMany', returnAll: true },
			},
			{
				type,
				name: 'Avatar',
				credentials,
				parameters: { resource: 'avatar', operation: 'get', id: '={{ $json.id }}' },
			},
			{
				type,
				name: 'Portrait',
				credentials,
				parameters: {
					resource: 'avatar',
					operation: 'create',
					imageUrl: 'https://example.org/image.jpg',
					name: 'Fixture',
					wait: true,
					timeout: 30,
				},
			},
			{
				type,
				name: 'Read Portrait',
				credentials,
				parameters: { resource: 'avatar', operation: 'getJob', jobId: '={{ $json.job.id }}' },
			},
			...['video', 'avatar'].map((resource) => ({
				type,
				name: resource + 'Jobs',
				credentials,
				parameters: {
					resource,
					operation: 'getManyJobs',
					returnAll: false,
					limit: 1,
					statuses: ['queued', 'processing'],
				},
			})),
			{
				type,
				name: 'Wait',
				credentials,
				parameters: {
					...video,
					avatarId: { ...avatarId, mode: 'id' },
					wait: true,
					download: true,
					timeout: 60,
				},
			},
		].map((n, i) => ({ ...n, id: randomUUID(), typeVersion: 1, position: [240 * i, 200] }));
		const connections = Object.fromEntries(
			nodes
				.slice(1)
				.map((n, i) => [nodes[i].name, { main: [[{ node: n.name, type: 'main', index: 0 }]] }]),
		);
		wf = await post('workflows', {
			name: 'Local test',
			nodes,
			connections,
			settings: { executionOrder: 'v1' },
			active: false,
		});
		console.log('Credential test and resource locator OK');
	} finally {
		if (server.exitCode === null) {
			server.kill('SIGTERM');
			await new Promise((resolve) => server.once('exit', resolve));
		}
	}
	const child = spawn(process.execPath, [...args, 'execute', '--id=' + wf.id, '--rawOutput'], {
		env,
		cwd: root,
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	let output = '';
	child.stdout.on('data', (d) => (output += d));
	child.stderr.resume();
	const code = await new Promise((resolve) => child.on('exit', resolve));
	if (code) throw Error('Mock workflow execution failed.');
	const data = JSON.parse(output.slice(output.indexOf('{'), output.lastIndexOf('}') + 1)).data
		.resultData.runData;
	const item = (name) => data[name][0].data.main[0][0];
	assert.equal(item('Public').json.avatarModel, 'spectrum');
	assert.equal(item('Custom').json.avatarId, item('Avatar').json.avatar.id);
	assert.equal(item('Credits').json.balance.availableCredits, '0');
	assert.equal(item('Subscription').json.subscription.billingPeriod, 'none');
	assert.equal(item('Immediate').json.status, 'queued');
	assert.equal(item('Read Portrait').json.job.avatarId, item('Avatar').json.avatar.id);
	assert.equal(item('Read').json.job.status, 'succeeded');
	for (const name of ['Standalone', 'Wait']) {
		const entry = item(name);
		assert.equal(entry.json.job.status, 'succeeded');
		assert(!entry.json.videoUrl && !entry.json.hevcVideoUrl);
		assert(!JSON.stringify(entry.json).includes('media.example.org'));
		assert.equal(Boolean(entry.json.hevcVideoUrlExpiresAt), name === 'Wait');
		assert.equal(entry.binary.data.mimeType, 'video/mp4');
		assert.equal(entry.binary.data.fileExtension, 'mp4');
	}
	const files = fs
		.readdirSync(root + '/.n8n', { recursive: true })
		.filter((p) => p.includes('binary_data/') && !p.endsWith('.metadata'))
		.map((p) => root + '/.n8n/' + p)
		.filter((p) => fs.statSync(p).isFile());
	assert.equal(files.length, 2);
	for (const [fixture, codec] of [
		['fixture.mp4', 'h264'],
		['transparent.mp4', 'hevc'],
	]) {
		const expected = fs.readFileSync(path.join(root, fixture));
		const file = files.find((p) => fs.readFileSync(p).equals(expected));
		assert(file, 'Missing binary for ' + fixture);
		const probe = execFileSync('ffprobe', [
			'-v',
			'error',
			'-select_streams',
			'v:0',
			'-show_entries',
			'stream=codec_name,width,height,duration',
			'-of',
			'json',
			file,
		]);
		assert.equal(JSON.parse(probe).streams[0].codec_name, codec);
		execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', file, '-f', 'null', '-']);
		console.log('Decoded anonymous MP4', JSON.parse(probe).streams[0]);
	}
	assert.deepEqual(events(), [
		'credential',
		'avatars',
		'public',
		'custom',
		'credits',
		'subscription',
		'create',
		'getJob',
		'anonymous-fixture.mp4',
		'getJob',
		'avatars',
		'getAvatar',
		'createAvatar',
		'getAvatarJob',
		'getAvatarJob',
		'videoJobs',
		'avatarJobs',
		'create',
		'getJob',
		'anonymous-transparent.mp4',
	]);
	console.log('Immediate, standalone download and wait+download OK', events());
}
console.log('Disposable directory', root);
main().catch((e) => {
	console.error(
		String(e.message)
			.replace(/https?:\S+/g, '[URL]')
			.slice(0, 800),
		events(),
	);
	process.exitCode = 1;
});
