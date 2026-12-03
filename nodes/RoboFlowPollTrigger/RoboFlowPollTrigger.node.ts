import type { IDataObject, INodeExecutionData, INodeType, INodeTypeDescription, IPollFunctions } from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';

import { asNodeError, CREDENTIAL_NAME, EVENT_OPTIONS, roboFlowRequest, statusOf } from '../RoboFlow/GenericFunctions';

/** At most this many pages of 100 events per check; the rest come on the next check. */
const MAX_PAGES_PER_POLL = 10;
const PAGE_SIZE = 100;

interface PollState extends IDataObject {
	cursor?: string;
	types?: string;
}

export class RoboFlowPollTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'RoboFlow Studio Poll Trigger',
		name: 'roboFlowPollTrigger',
		icon: { light: 'file:../../icons/roboflow.svg', dark: 'file:../../icons/roboflow.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Checks RoboFlow for new events on a schedule. Works with n8n on your own computer.',
		defaults: {
			name: 'RoboFlow Studio Poll Trigger',
		},
		polling: true,
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: CREDENTIAL_NAME,
				required: true,
			},
		],
		properties: [
			{
				displayName:
					'n8n asks RoboFlow for new events, so it works without a public address. The API key needs "Read events". RoboFlow keeps events for 7 days.',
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

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const state = this.getWorkflowStaticData('node') as PollState;
		const events = this.getNodeParameter('events') as string[];
		const types = [...events].sort().join(',');

		if (this.getMode() === 'manual') {
			// A test run shows one stored event, so the next nodes can be set up with real data
			const page = await roboFlowRequest.call(this, 'GET', '/events', { qs: { types, limit: PAGE_SIZE } });
			const list = Array.isArray(page.events) ? (page.events as IDataObject[]) : [];
			if (list.length === 0) return null;
			return [this.helpers.returnJsonArray([list[list.length - 1]])];
		}

		// First check, or the events changed: start from now, never replay old events
		if (!state.cursor || state.types !== types) {
			const start = await roboFlowRequest.call(this, 'GET', '/events', { qs: { after: 'latest', types } });
			state.cursor = String(start.next_cursor ?? '');
			state.types = types;
			return null;
		}

		const found: IDataObject[] = [];
		let cursor = state.cursor;
		for (let page = 0; page < MAX_PAGES_PER_POLL; page++) {
			let answer: IDataObject;
			try {
				answer = await roboFlowRequest.call(this, 'GET', '/events', { qs: { after: cursor, types, limit: PAGE_SIZE } });
			} catch (error) {
				if (statusOf(error) === 400 && page === 0) {
					// The saved cursor is no longer understood: start again from now
					delete state.cursor;
					return null;
				}
				throw asNodeError(this.getNode(), error);
			}
			if (Array.isArray(answer.events)) found.push(...(answer.events as IDataObject[]));
			if (typeof answer.next_cursor === 'string' && answer.next_cursor) cursor = answer.next_cursor;
			if (answer.has_more !== true) break;
		}
		state.cursor = cursor;

		if (found.length === 0) return null;
		return [this.helpers.returnJsonArray(found)];
	}
}
