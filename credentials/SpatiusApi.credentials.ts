import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';
import { baseURL, userAgent } from '../nodes/Spatius/version';

export class SpatiusApi implements ICredentialType {
	name = 'spatiusApi';
	displayName = 'Spatius API';
	documentationUrl = 'https://docs.spatius.ai/api-reference/authentication';
	icon = 'file:../nodes/Spatius/spatius.svg' as const;
	properties: INodeProperties[] = [
		{
			displayName: 'App ID',
			name: 'appId',
			type: 'string',
			default: '',
			required: true,
		},
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
		},
	];
	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				'X-App-ID': '={{$credentials.appId}}',
				'X-API-Key': '={{$credentials.apiKey}}',
				'User-Agent': userAgent,
			},
		},
	};
	test: ICredentialTestRequest = {
		request: {
			baseURL,
			url: '/avatars',
			method: 'GET',
			qs: { 'pagination.pageSize': 1 },
			headers: { 'User-Agent': userAgent },
			disableFollowRedirect: true,
		},
	};
}
