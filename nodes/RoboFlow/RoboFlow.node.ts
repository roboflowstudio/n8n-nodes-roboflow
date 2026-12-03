import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import {
	conversationFields,
	conversationOperations,
	orderOperations,
	recordFields,
	resourceProperty,
	sheetFields,
	sheetOperations,
	ticketOperations,
} from './descriptions';
import {
	chunk,
	asNodeError,
	CREDENTIAL_NAME,
	fieldsToData,
	idempotencyKey,
	loadSheets,
	roboFlowRequest,
	writableColumnOptions,
} from './GenericFunctions';

/** The API takes at most this many rows in one upsert call. */
const MAX_UPSERT_ROWS = 500;

const recordPath = (resource: string) => (resource === 'ticket' ? 'tickets' : 'orders');

export class RoboFlow implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'RoboFlow Studio',
		name: 'roboFlow',
		icon: { light: 'file:../../icons/roboflow.svg', dark: 'file:../../icons/roboflow.dark.svg' },
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Answer chats, add orders and tickets, and update sheets in RoboFlow',
		defaults: {
			name: 'RoboFlow Studio',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: CREDENTIAL_NAME,
				required: true,
			},
		],
		properties: [
			resourceProperty,
			conversationOperations,
			orderOperations,
			ticketOperations,
			sheetOperations,
			...conversationFields,
			...recordFields,
			...sheetFields,
		],
	};

	methods = {
		loadOptions: {
			async getRecordColumns(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const slug = recordPath(this.getNodeParameter('resource', 'order') as string);
				const sheets = await loadSheets.call(this);
				return writableColumnOptions(sheets.find((s) => s.slug === slug)).filter((o) => o.value !== 'status');
			},

			async getRecordStatuses(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const slug = recordPath(this.getNodeParameter('resource', 'order') as string);
				const sheets = await loadSheets.call(this);
				const column = sheets.find((s) => s.slug === slug)?.columns.find((c) => c.key === 'status');
				return (column?.options ?? []).map((value) => ({ name: value, value }));
			},

			async getSheets(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const sheets = await loadSheets.call(this);
				return sheets.filter((s) => s.bulk_writable).map((s) => ({ name: s.name || s.slug, value: s.slug }));
			},

			async getSheetColumns(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const slug = this.getNodeParameter('sheet', '') as string;
				if (!slug) return [];
				const sheets = await loadSheets.call(this);
				return writableColumnOptions(sheets.find((s) => s.slug === slug));
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];
		const resource = this.getNodeParameter('resource', 0) as string;
		const operation = this.getNodeParameter('operation', 0) as string;

		if (resource === 'sheet' && operation === 'upsert') {
			return [await upsertRows.call(this, items)];
		}

		const executionId = this.getExecutionId();
		const nodeId = this.getNode().id;

		for (let i = 0; i < items.length; i++) {
			try {
				const onceHeader = { 'Idempotency-Key': idempotencyKey(executionId, nodeId, i) };
				let response: IDataObject;

				if (resource === 'conversation') {
					const id = encodeURIComponent((this.getNodeParameter('conversationId', i) as string).trim());
					if (!id) throw new NodeOperationError(this.getNode(), 'Conversation ID is empty', { itemIndex: i });
					if (operation === 'get') {
						response = await roboFlowRequest.call(this, 'GET', `/conversations/${id}`);
					} else if (operation === 'sendMessage') {
						const text = this.getNodeParameter('text', i) as string;
						response = await roboFlowRequest.call(this, 'POST', `/conversations/${id}/messages`, {
							body: { text },
							headers: onceHeader,
						});
					} else if (operation === 'takeOver') {
						const options = this.getNodeParameter('options', i, {}) as IDataObject;
						const body: IDataObject = {};
						if (options.minutes !== undefined) body.minutes = Math.round(Number(options.minutes));
						response = await roboFlowRequest.call(this, 'POST', `/conversations/${id}/takeover`, { body });
					} else if (operation === 'handBack') {
						response = await roboFlowRequest.call(this, 'POST', `/conversations/${id}/handback`, { body: {} });
					} else {
						throw new NodeOperationError(this.getNode(), `Unknown operation: ${operation}`, { itemIndex: i });
					}
				} else if (resource === 'order' || resource === 'ticket') {
					const path = `/${recordPath(resource)}`;
					if (operation === 'get' || operation === 'update') {
						const number = encodeURIComponent((this.getNodeParameter('number', i) as string).trim());
						if (!number) throw new NodeOperationError(this.getNode(), 'Number is empty', { itemIndex: i });
						if (operation === 'get') {
							response = await roboFlowRequest.call(this, 'GET', `${path}/${number}`);
						} else {
							const body = recordBody.call(this, i, false);
							response = await roboFlowRequest.call(this, 'PATCH', `${path}/${number}`, { body });
						}
					} else if (operation === 'create') {
						const body = recordBody.call(this, i, true);
						response = await roboFlowRequest.call(this, 'POST', path, { body, headers: onceHeader });
					} else {
						throw new NodeOperationError(this.getNode(), `Unknown operation: ${operation}`, { itemIndex: i });
					}
				} else {
					throw new NodeOperationError(this.getNode(), `Unknown resource: ${resource}`, { itemIndex: i });
				}

				returnData.push({ json: response, pairedItem: { item: i } });
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				throw asNodeError(this.getNode(), error);
			}
		}

		return [returnData];
	}
}

/** The body of an order or ticket create / update call. */
function recordBody(this: IExecuteFunctions, itemIndex: number, creating: boolean): IDataObject {
	const data = fieldsToData(this.getNodeParameter('fields', itemIndex, {}) as IDataObject);
	const extra = this.getNodeParameter('additionalFields', itemIndex, {}) as IDataObject;
	const body: IDataObject = { data };
	const status = typeof extra.status === 'string' ? extra.status.trim() : '';
	if (status) body.status = status;
	const conversationId = typeof extra.conversationId === 'string' ? extra.conversationId.trim() : '';
	if (creating && conversationId) body.conversation_id = conversationId;
	if (!creating && Object.keys(data).length === 0 && !status) {
		throw new NodeOperationError(this.getNode(), 'Add at least one field or a status to update', { itemIndex });
	}
	return body;
}

/** Sends all input items as rows, 500 at a time; one output item per call. */
async function upsertRows(this: IExecuteFunctions, items: INodeExecutionData[]): Promise<INodeExecutionData[]> {
	const sheet = this.getNodeParameter('sheet', 0) as string;
	const key = this.getNodeParameter('key', 0) as string;
	const createMissing = this.getNodeParameter('createMissing', 0, true) as boolean;
	const mapping = this.getNodeParameter('mapping', 0, 'auto') as string;

	let writable: Set<string> | null = null;
	if (mapping === 'auto') {
		const found = (await loadSheets.call(this)).find((s) => s.slug === sheet);
		if (!found) throw new NodeOperationError(this.getNode(), `The project has no sheet "${sheet}"`);
		writable = new Set(found.columns.filter((c) => !c.read_only).map((c) => c.key));
	}

	const rows: Array<{ row: IDataObject; item: number }> = [];
	for (let i = 0; i < items.length; i++) {
		let row: IDataObject;
		if (writable) {
			row = {};
			for (const [column, value] of Object.entries(items[i].json)) {
				if (writable.has(column)) row[column] = value;
			}
		} else {
			row = fieldsToData(this.getNodeParameter('columns', i, {}) as IDataObject);
		}
		if (Object.keys(row).length > 0) rows.push({ row, item: i });
	}
	if (rows.length === 0) {
		throw new NodeOperationError(this.getNode(), 'No input item has a field named like a column of this sheet');
	}

	const out: INodeExecutionData[] = [];
	for (const part of chunk(rows, MAX_UPSERT_ROWS)) {
		const pairedItem = part.map((r) => ({ item: r.item }));
		try {
			const response = await roboFlowRequest.call(this, 'POST', `/sheets/${encodeURIComponent(sheet)}/rows:upsert`, {
				body: { key, rows: part.map((r) => r.row), create_missing: createMissing },
			});
			out.push({ json: response, pairedItem });
		} catch (error) {
			if (this.continueOnFail()) {
				out.push({ json: { error: (error as Error).message }, pairedItem });
				continue;
			}
			throw asNodeError(this.getNode(), error);
		}
	}
	return out;
}
