import { createHmac, timingSafeEqual } from 'crypto';
import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	INodePropertyOptions,
	JsonObject, INode
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError } from 'n8n-workflow';

export const CREDENTIAL_NAME = 'roboFlowApi';
export const API_PREFIX = '/api/engine/v1';

/** RoboFlow signs each call with `t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>`. */
export const SIGNATURE_HEADER = 'x-roboflow-signature';
export const SIGNATURE_TOLERANCE_SECONDS = 300;

/** The events a workflow can start from (the same list the RoboFlow app shows). */
export const EVENT_OPTIONS: INodePropertyOptions[] = [
	{ name: 'Comment Received', value: 'comment.received', description: 'A new comment on an Instagram or Facebook post' },
	{ name: 'Conversation Flagged as Bot', value: 'conversation.bot_flagged', description: 'A chat was paused because the other side looks like a bot' },
	{ name: 'Conversation Handed Back', value: 'conversation.handed_back', description: 'A chat went back to the AI' },
	{ name: 'Conversation Taken Over', value: 'conversation.taken_over', description: 'A person took a chat over from the AI' },
	{ name: 'Credits Low', value: 'credits.low', description: 'The project is running out of AI credits' },
	{ name: 'Message Received', value: 'message.received', description: 'A customer sent a message' },
	{
		name: 'Message Reply Needed',
		value: 'message.reply_needed',
		description: 'This workflow answers the customers instead of the AI (Developer and God plans, one connection per project)',
	},
	{ name: 'Message Sent', value: 'message.sent', description: 'The AI, a team member or the API sent a message' },
	{ name: 'Order Created', value: 'order.created', description: 'A new order' },
	{ name: 'Order Updated', value: 'order.updated', description: 'An order changed' },
	{ name: 'Ticket Created', value: 'ticket.created', description: 'A new ticket' },
	{ name: 'Ticket Updated', value: 'ticket.updated', description: 'A ticket changed' },
];

export const EVENT_TYPES: string[] = EVENT_OPTIONS.map((o) => String(o.value));

type RequestContext = IExecuteFunctions | IHookFunctions | ILoadOptionsFunctions;

/** The address of the RoboFlow app, without a trailing slash. */
export function normalizeBaseUrl(raw: unknown): string {
	const value = typeof raw === 'string' ? raw.trim() : '';
	return (value || 'https://roboflows.studio').replace(/\/+$/, '');
}

/** The HTTP status of a failed request, whichever shape the error has. */
export function statusOf(error: unknown): number {
	const e = error as {
		httpCode?: string | number;
		statusCode?: number;
		response?: { status?: number; statusCode?: number };
		cause?: { response?: { status?: number } };
	};
	const raw = e?.httpCode ?? e?.statusCode ?? e?.response?.status ?? e?.response?.statusCode ?? e?.cause?.response?.status;
	const n = Number(raw);
	return Number.isFinite(n) ? n : 0;
}

/** RoboFlow answers errors as `{ error, message }`; this finds that answer on a failed request. */
export function apiProblem(error: unknown): { code: string; message: string } | null {
	const e = error as {
		response?: { body?: unknown; data?: unknown };
		cause?: { response?: { body?: unknown; data?: unknown } };
		context?: { data?: unknown };
	};
	// n8n's request helpers already wrap a failed call in a NodeApiError, which keeps the body in context.data
	const candidates = [
		e?.response?.body,
		e?.response?.data,
		e?.context?.data,
		e?.cause?.response?.body,
		e?.cause?.response?.data,
	];
	for (const candidate of candidates) {
		let body = candidate;
		if (typeof body === 'string') {
			try {
				body = JSON.parse(body);
			} catch {
				body = null;
			}
		}
		if (body && typeof body === 'object' && typeof (body as IDataObject).message === 'string') {
			const b = body as IDataObject;
			return { code: String(b.error ?? ''), message: String(b.message) };
		}
	}
	return null;
}

/** Passes a node error on as it is; wraps anything else so n8n shows it properly. */
export function asNodeError(node: INode, error: unknown): NodeApiError | NodeOperationError {
	if (error instanceof NodeApiError || error instanceof NodeOperationError) return error;
	return new NodeOperationError(node, error as Error);
}

/** Calls the RoboFlow API with the key from the credential. */
export async function roboFlowRequest(
	this: RequestContext,
	method: IHttpRequestMethods,
	path: string,
	options: { body?: IDataObject; qs?: IDataObject; headers?: IDataObject } = {},
): Promise<IDataObject> {
	const credentials = await this.getCredentials(CREDENTIAL_NAME);
	const request: IHttpRequestOptions = {
		method,
		url: `${normalizeBaseUrl(credentials.baseUrl)}${API_PREFIX}${path}`,
		json: true,
		headers: { Accept: 'application/json', ...(options.headers ?? {}) },
	};
	if (options.body !== undefined) request.body = options.body;
	if (options.qs !== undefined) request.qs = options.qs;

	try {
		const response = (await this.helpers.httpRequestWithAuthentication.call(this, CREDENTIAL_NAME, request)) as unknown;
		return response && typeof response === 'object' ? (response as IDataObject) : {};
	} catch (error) {
		const problem = apiProblem(error);
		// n8n already wrapped the failure in a NodeApiError with a generic text such as "Forbidden - perhaps
		// check your credentials?", and wrapping it again hands back that same error. Put RoboFlow's own
		// answer on it instead, so the user sees what to fix (for example the scope the key is missing).
		if (error instanceof NodeApiError) {
			if (problem) {
				error.message = problem.message;
				error.description = problem.code ? `RoboFlow error code: ${problem.code}` : undefined;
			}
			// NodeApiError hands an existing NodeApiError back as it is, so this throws the updated one
			throw new NodeApiError(this.getNode(), error as unknown as JsonObject);
		}
		throw new NodeApiError(this.getNode(), error as JsonObject, {
			message: problem ? problem.message : undefined,
			description: problem?.code ? `RoboFlow error code: ${problem.code}` : undefined,
			httpCode: statusOf(error) ? String(statusOf(error)) : undefined,
		});
	}
}

/**
 * Checks a RoboFlow signature: the header's time must be within five minutes of now, and the HMAC
 * of "<time>.<raw body>" must match (compared in constant time).
 */
export function verifySignature(
	secret: string,
	header: string | string[] | undefined,
	rawBody: string,
	nowSeconds = Math.floor(Date.now() / 1000),
	toleranceSeconds = SIGNATURE_TOLERANCE_SECONDS,
): boolean {
	const value = Array.isArray(header) ? header[0] : header;
	if (!secret || !value) return false;
	const parts = new Map<string, string>();
	for (const piece of value.split(',')) {
		const i = piece.indexOf('=');
		if (i > 0) parts.set(piece.slice(0, i).trim(), piece.slice(i + 1).trim());
	}
	const t = Number(parts.get('t'));
	const v1 = parts.get('v1') ?? '';
	if (!Number.isInteger(t) || !/^[0-9a-f]{64}$/.test(v1)) return false;
	if (Math.abs(nowSeconds - t) > toleranceSeconds) return false;
	const expected = Buffer.from(createHmac('sha256', secret).update(`${t}.${rawBody}`, 'utf8').digest('hex'), 'hex');
	return timingSafeEqual(expected, Buffer.from(v1, 'hex'));
}

/**
 * The Idempotency-Key for one item of one run: a retry of the same request within 24 hours gets the
 * first answer back instead of a second message, order or ticket.
 */
export function idempotencyKey(executionId: string | undefined, nodeId: string | undefined, itemIndex: number): string {
	const clean = (s: string | undefined) => (s ?? '').replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 40);
	const run = clean(executionId) || 'manual';
	const node = clean(nodeId).slice(0, 12) || 'node';
	return `n8n:${run}:${node}:${itemIndex}`.slice(0, 100);
}

/** Splits a list into chunks of at most `size`. */
export function chunk<T>(list: T[], size: number): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
	return out;
}

export interface SheetColumn {
	key: string;
	name: string;
	type: string;
	required: boolean;
	read_only: boolean;
	options?: string[];
}

export interface Sheet {
	slug: string;
	name: string;
	bulk_writable: boolean;
	columns: SheetColumn[];
}

/** The project's sheets and their columns. */
export async function loadSheets(this: RequestContext): Promise<Sheet[]> {
	const response = await roboFlowRequest.call(this, 'GET', '/sheets');
	return Array.isArray(response.sheets) ? (response.sheets as unknown as Sheet[]) : [];
}

/** Columns a workflow may write, as dropdown options. */
export function writableColumnOptions(sheet: Sheet | undefined): INodePropertyOptions[] {
	return (sheet?.columns ?? [])
		.filter((c) => !c.read_only)
		.map((c) => ({
			name: c.name || c.key,
			value: c.key,
			description: `${c.type}${c.required ? ', required' : ''}${c.options?.length ? `: ${c.options.join(', ')}` : ''}`,
		}));
}

/** Turns the "Fields" list of the node into the `data` object of the API. */
export function fieldsToData(fields: IDataObject | undefined): IDataObject {
	const list = Array.isArray(fields?.field) ? (fields?.field as IDataObject[]) : [];
	const data: IDataObject = {};
	for (const entry of list) {
		const key = typeof entry.column === 'string' ? entry.column.trim() : '';
		if (key) data[key] = entry.value as IDataObject[keyof IDataObject];
	}
	return data;
}
