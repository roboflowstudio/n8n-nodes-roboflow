import type { IAuthenticateGeneric, Icon, ICredentialTestRequest, ICredentialType, INodeProperties } from 'n8n-workflow';

export class RoboFlowApi implements ICredentialType {
	name = 'roboFlowApi';

	displayName = 'RoboFlow Studio API';

	icon: Icon = { light: 'file:../icons/roboflow.svg', dark: 'file:../icons/roboflow.dark.svg' };

	documentationUrl = 'https://github.com/roboflowstudio/n8n-nodes-roboflowstudio?tab=readme-ov-file#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			placeholder: 'rf_live_…',
			description:
				'A project API key from RoboFlow: Integrations, API keys, Create key. It is shown once. Tick only what the workflow needs.',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			required: true,
			default: 'https://roboflows.studio',
			description: 'The address of the RoboFlow app. Keep the default unless RoboFlow told you another one.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl.replace(/\\/+$/, "")}}/api/engine/v1',
			url: '/me',
			method: 'GET',
		},
	};
}
