import type { IDataObject } from 'n8n-workflow';

export class SafeError extends Error {}

export function uuid(value: unknown) {
	if (typeof value !== 'string' || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(value))
		throw new SafeError('Enter a valid UUID.');
	return value;
}

export function media(value: unknown, download = false) {
	const message = download
		? 'Invalid download link. Read the job again.'
		: 'Enter a public HTTP or HTTPS media URL without credentials.';
	if (
		typeof value !== 'string' ||
		value.length > 4096 ||
		!/^(https?):\/\/[^/?#@\s\\]+([/?#][^\s\\]*)?$/.test(value)
	)
		throw new SafeError(message);
	if (!URL.canParse(value)) throw new SafeError(message);
	const url = new URL(value);
	const host = url.hostname.replace(/\.$/, '');
	// Reject literal IPs (including normalized integer/hex forms), local names and userinfo.
	if (
		!host.includes('.') ||
		host.includes(':') ||
		/(?:^|\.)(?:local|localhost|internal|home|lan|\d+)$/i.test(host) ||
		url.username ||
		url.password ||
		(download && (url.protocol !== 'https:' || url.port || value.includes('#')))
	)
		throw new SafeError(message);
	return value;
}

export function numberIn(value: unknown, min: number, max: number, integer = false) {
	if (
		typeof value !== 'number' ||
		!Number.isFinite(value) ||
		value < min ||
		value > max ||
		(integer && !Number.isInteger(value))
	)
		throw new SafeError('Enter a valid number between ' + min + ' and ' + max + '.');
	return value;
}

function field(value: unknown, max: number, min = 1) {
	if (typeof value !== 'string' || !value.trim() || value.length < min || value.length > max)
		throw new SafeError('Enter nonblank text between ' + min + ' and ' + max + ' characters.');
	return value;
}

export function videoBody(
	id: unknown,
	source: unknown,
	input: IDataObject,
	opt: IDataObject,
): IDataObject {
	const body: IDataObject = { avatarId: uuid(id) };
	if (source === 'audioUrl' && input.text === undefined && input.voiceId === undefined) {
		body.audioUrl = media(input.audioUrl);
	} else if (source === 'script' && input.audioUrl === undefined) {
		const s: IDataObject = { text: field(input.text, 30000), voiceId: field(input.voiceId, 128) };
		if (input.language !== undefined) s.language = field(input.language, 16, 2);
		if (input.speed !== undefined) s.speed = numberIn(input.speed, 0.6, 1.5);
		body.script = s;
	} else throw new SafeError('Select exactly one source, Script or Audio URL.');
	if (opt.name !== undefined) body.name = field(opt.name, 128);
	if (opt.requestId !== undefined) body.requestId = uuid(opt.requestId);
	if (opt.backgroundUrl !== undefined) body.backgroundUrl = media(opt.backgroundUrl);
	const video: IDataObject = {};
	for (const key of ['width', 'height']) {
		if (opt[key] === undefined) continue;
		const n = numberIn(opt[key], 64, 1920, true);
		if (n % 2) throw new SafeError('Width and height must be even.');
		video[key] = n;
	}
	if (Number(video.width ?? 1024) * Number(video.height ?? 1024) > 2073600)
		throw new SafeError('Limit the frame to 2,073,600 pixels.');
	for (const key of ['leadInSeconds', 'leadOutSeconds'])
		if (opt[key] !== undefined) video[key] = numberIn(opt[key], 0, 10);
	if (opt.avatarScale !== undefined) video.avatarScale = numberIn(opt.avatarScale, 0.2, 3);
	const pos: IDataObject = {};
	for (const key of ['x', 'y']) if (opt[key] !== undefined) pos[key] = numberIn(opt[key], 0, 1);
	if (Object.keys(pos).length) video.avatarPosition = pos;
	if (opt.fit !== undefined) {
		if (opt.fit !== 'contain' && opt.fit !== 'crop') throw new SafeError('Select a valid fit.');
		video.fit = opt.fit;
	}
	if (opt.backgroundFit !== undefined) {
		if (!['contain', 'cover', 'stretch'].includes(String(opt.backgroundFit)))
			throw new SafeError('Select a background fit.');
		video.backgroundFit = opt.backgroundFit;
	}
	if (opt.backgroundColor !== undefined) {
		if (!/^#[\da-f]{6}$/i.test(String(opt.backgroundColor)))
			throw new SafeError('Enter a six-digit RGB hex color.');
		video.backgroundColor = opt.backgroundColor;
	}
	if (Object.keys(video).length) body.video = video;
	return body;
}
