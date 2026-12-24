// Preload only in the disposable n8n process. Block all non-loopback HTTP except mocks.
const nock = require('nock');
const fs = require('node:fs');
const path = require('node:path');
const root = process.env.N8N_USER_FOLDER;
const trace = (event) => fs.appendFileSync(path.join(root, 'events'), event + '\n');
nock.disableNetConnect();
nock.enableNetConnect(/^(127\.0\.0\.1|localhost)(:\d+)?$/);
let submissions = 0;
const base = 'https://console.spatius.ai';
const id = '10000000-0000-4000-8000-000000000001';
const job = '20000000-0000-4000-8000-000000000002';
const createdAt = '2026-01-01T00:00:00Z';
const ua = 'n8n-nodes-spatius/' + require('../package.json').version;
const api = nock(base, {
	reqheaders: { 'user-agent': ua, 'x-app-id': 'fixture-app', 'x-api-key': 'fixture-key' },
}).persist();
api
	.get('/v1/open/avatars')
	.query({ 'pagination.pageSize': '1' })
	.reply(() => {
		trace('credential');
		return [200, { avatars: [], pagination: {} }];
	});
api
	.get('/v1/open/avatars')
	.query({ 'pagination.pageSize': '99' })
	.reply(() => {
		trace('avatars');
		return [200, { avatars: [{ id, name: 'Fixture' }], pagination: { totalCount: 1 } }];
	});
api
	.post('/v1/open/videos', { avatarId: id, script: { text: 'Hello', voiceId: 'fixture' } })
	.reply(() => {
		submissions++;
		trace('create');
		return [200, { jobId: job, status: 'queued', createdAt }];
	});
api.get('/v1/open/video-jobs/' + job).reply(() => {
	trace('getJob');
	return [
		200,
		{
			job: {
				id: job,
				avatarId: id,
				name: 'Fixture',
				status: 'succeeded',
				createdAt,
				updatedAt: createdAt,
			},
			...(submissions === 1
				? {
						videoUrl: 'https://media.example.org/fixture.mp4',
						videoUrlExpiresAt: new Date(Date.now() + 900000).toISOString(),
					}
				: {
						videoUrl: 'https://media.example.org/primary.webm',
						videoUrlExpiresAt: new Date(Date.now() + 300000).toISOString(),
						hevcVideoUrl: 'https://media.example.org/transparent.mp4',
						hevcVideoUrlExpiresAt: new Date(Date.now() + 900000).toISOString(),
					}),
		},
	];
});
for (const file of ['fixture.mp4', 'transparent.mp4'])
	nock('https://media.example.org', {
		reqheaders: { 'user-agent': ua },
		badheaders: ['x-api-key', 'x-app-id', 'authorization', 'cookie'],
	})
		.persist()
		.get('/' + file)
		.reply(() => {
			trace('anonymous-' + file);
			return [200, fs.readFileSync(path.join(root, file)), { 'Content-Type': 'video/mp4' }];
		});
nock.emitter.on('no match', (req) => {
	if (String(req.host || req.options?.hostname).includes('spatius')) trace('rejected-api');
});

api
	.post('/v1/open/avatars', { name: 'Fixture', imageUrl: 'https://example.org/image.jpg' })
	.reply(() => {
		trace('createAvatar');
		return [200, { jobId: job, status: 'queued', createdAt }];
	});
api.get('/v1/open/avatar-jobs/' + job).reply(() => {
	trace('getAvatarJob');
	return [200, { job: { id: job, status: 'succeeded', avatarId: id } }];
});
api.get('/v1/open/avatars/' + id).reply(() => {
	trace('getAvatar');
	return [200, { avatar: { id, name: 'Fixture' } }];
});
for (const kind of ['video', 'avatar']) {
	api
		.get('/v1/open/' + kind + '-jobs')
		.query({ 'pagination.pageSize': '1', statuses: ['queued', 'processing'] })
		.reply(() => {
			trace(kind + 'Jobs');
			return [
				200,
				{
					jobs: [
						{
							id: job,
							status: 'queued',
							name: 'Fixture',
							avatarId: id,
							createdAt,
							updatedAt: createdAt,
						},
					],
					pagination: { totalCount: 1 },
				},
			];
		});
}
api
	.get('/v1/open/public-avatars')
	.query({ 'pagination.pageSize': '1', avatarModels: ['prism', 'spectrum'] })
	.reply(() => {
		trace('public');
		return [200, { publicAvatars: [{ id, avatarModel: 'spectrum' }], pagination: {} }];
	});
api
	.get('/v1/open/custom-avatars')
	.query({ 'pagination.pageSize': '1', statuses: 'CUSTOM_AVATAR_STATUS_SUCCESS' })
	.reply(() => {
		trace('custom');
		return [
			200,
			{
				avatars: [
					{ id, avatarId: id, avatarModel: 'prism', status: 'CUSTOM_AVATAR_STATUS_SUCCESS' },
				],
				pagination: {},
			},
		];
	});
api.get('/v1/open/credits').reply(() => {
	trace('credits');
	return [200, { balance: { availableCredits: '0', isUnlimited: false } }];
});
api.get('/v1/open/subscription').reply(() => {
	trace('subscription');
	return [
		200,
		{
			subscription: {
				planName: 'Example',
				billingPeriod: 'none',
				status: 'active',
				entitlements: {
					monthlyCredits: '0',
					isUnlimited: false,
					maxConcurrentConnections: 1,
					maxSessionDurationMinutes: 1,
				},
			},
		},
	];
});
