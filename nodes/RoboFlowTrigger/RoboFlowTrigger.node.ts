import type {
	IDataObject,
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';

import {
	asNodeError,
	CREDENTIAL_NAME,
	EVENT_OPTIONS,
	roboFlowRequest,
	SIGNATURE_HEADER,
	statusOf,
	verifySignature,
} from '../RoboFlow/GenericFunctions';

interface HookState extends IDataObject {
	webhookId?: string;
	signingSecret?: string;
}

const sameEvents = (a: unknown, b: string[]) =>
	Array.isArray(a) && a.length === b.length && [...a].sort().join(',') === [...b].sort().join(',');

export class RoboFlowTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'RoboFlow Studio Trigger',
		name: 'roboFlowTrigger',
		icon: { light: 'file:../../icons/roboflow.svg', dark: 'file:../../icons/roboflow.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Starts the workflow the moment something happens in RoboFlow',
		defaults: {
			name: 'RoboFlow Studio Trigger',
		},
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: CREDENTIAL_NAME,
				required: true,
			},
		],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName:
					'RoboFlow must reach this n8n over the internet (n8n Cloud or n8n on a server with a public https address). For n8n on your own computer use the RoboFlow Studio Poll Trigger. The API key needs "Add and remove webhooks".',
				name: 'notice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				default: [],
				options: EVENT_OPTIONS,
				description: 'The events that start this workflow',
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const state = this.getWorkflowStaticData('node') as HookState;
				if (!state.webhookId) return false;
				const url = this.getNodeWebhookUrl('default');
				const events = this.getNodeParameter('events') as string[];
				try {
					const hook = await roboFlowRequest.call(this, 'GET', `/webhooks/${encodeURIComponent(state.webhookId)}`);
					if (hook.url === url && sameEvents(hook.events, events) && state.signingSecret) return true;
					// The address or the events changed: replace the webhook
					await roboFlowRequest.call(this, 'DELETE', `/webhooks/${encodeURIComponent(state.webhookId)}`);
				} catch (error) {
					if (statusOf(error) !== 404) throw asNodeError(this.getNode(), error);
				}
				delete state.webhookId;
				delete state.signingSecret;
				return false;
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const state = this.getWorkflowStaticData('node') as HookState;
				const url = this.getNodeWebhookUrl('default');
				const events = this.getNodeParameter('events') as string[];
				const workflowName = String(this.getWorkflow().name ?? '').trim();
				const response = await roboFlowRequest.call(this, 'POST', '/webhooks', {
					body: {
						url,
						events,
						name: workflowName ? `n8n: ${workflowName}` : 'n8n node',
					},
				});
				if (typeof response.id !== 'string' || typeof response.signing_secret !== 'string') return false;
				state.webhookId = response.id;
				state.signingSecret = response.signing_secret;
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const state = this.getWorkflowStaticData('node') as HookState;
				if (state.webhookId) {
					try {
						await roboFlowRequest.call(this, 'DELETE', `/webhooks/${encodeURIComponent(state.webhookId)}`);
					} catch (error) {
						// Already removed in the app: nothing left to do
						if (statusOf(error) !== 404) return false;
					}
				}
				delete state.webhookId;
				delete state.signingSecret;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const state = this.getWorkflowStaticData('node') as HookState;
		const request = this.getRequestObject();
		const response = this.getResponseObject();
		const rawBody = Buffer.isBuffer(request.rawBody) ? request.rawBody.toString('utf8') : '';
		const headers = this.getHeaderData();

		if (!rawBody || !verifySignature(String(state.signingSecret ?? ''), headers[SIGNATURE_HEADER], rawBody)) {
			response.status(401).json({ error: 'INVALID_SIGNATURE' });
			return { noWebhookResponse: true };
		}

		const body = this.getBodyData();
		const events = this.getNodeParameter('events') as string[];
		if (typeof body.type !== 'string' || !events.includes(body.type)) {
			// A signed call for an event this workflow does not use (for example "Send test" in the app)
			response.status(200).json({ received: true, ignored: true });
			return { noWebhookResponse: true };
		}

		return {
			workflowData: [this.helpers.returnJsonArray(body)],
		};
	}
}
