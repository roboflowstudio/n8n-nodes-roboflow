// Unit tests for the built nodes (run with `npm test`, which builds first). Synthetic values only.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');

const lib = require('../dist/nodes/RoboFlow/GenericFunctions.js');
const { RoboFlow } = require('../dist/nodes/RoboFlow/RoboFlow.node.js');
const { RoboFlowTrigger } = require('../dist/nodes/RoboFlowTrigger/RoboFlowTrigger.node.js');
const { RoboFlowPollTrigger } = require('../dist/nodes/RoboFlowPollTrigger/RoboFlowPollTrigger.node.js');
const { RoboFlowApi } = require('../dist/credentials/RoboFlowApi.credentials.js');

const SECRET = `whsec_${'ab'.repeat(32)}`;
const BASE = 'https://app.example.com';
const sign = (secret, t, body) => `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`, 'utf8').digest('hex')}`;

/** A fake n8n context: answers requests from `routes` and records them. */
function context({ params = {}, items = [{ json: {} }], routes = {}, staticData = {}, mode = 'trigger', extra = {} } = {}) {
	const calls = [];
	const ctx = {
		calls,
		staticData,
		getCredentials: async () => ({ apiKey: 'rf_live_test', baseUrl: `${BASE}/` }),
		getNode: () => ({ id: 'node-1234-5678', name: 'RoboFlow', type: 'roboFlow', typeVersion: 1, parameters: {} }),
		getNodeParameter: (name, _i, fallback) => (name in params ? params[name] : fallback),
		getInputData: () => items,
		getExecutionId: () => 'exec-42',
		getMode: () => mode,
		getWorkflow: () => ({ id: 'w1', name: 'Orders to Sheets', active: true }),
		getWorkflowStaticData: () => staticData,
		getNodeWebhookUrl: () => 'https://n8n.example.com/webhook/abc/webhook',
		continueOnFail: () => false,
		helpers: {
			returnJsonArray: (data) => (Array.isArray(data) ? data : [data]).map((json) => ({ json })),
			httpRequestWithAuthentication: async (credentialName, request) => {
				assert.equal(credentialName, 'roboFlowApi');
				calls.push(request);
				const path = request.url.replace(`${BASE}/api/engine/v1`, '');
				const handler = routes[`${request.method} ${path.split('?')[0]}`];
				if (!handler) throw Object.assign(new Error('not found'), { httpCode: '404', response: { status: 404 } });
				return handler(request);
			},
		},
		...extra,
	};
	return ctx;
}

describe('signature check', () => {
	const now = 1_800_000_000;
	const body = JSON.stringify({ type: 'order.created', data: { note: 'طلب جديد' } });

	it('accepts a fresh signature over the raw body, Arabic text included', () => {
		assert.equal(lib.verifySignature(SECRET, sign(SECRET, now, body), body, now), true);
		assert.equal(lib.verifySignature(SECRET, [sign(SECRET, now - 299, body)], body, now), true);
	});

	it('refuses a changed body, another secret, an old time and broken headers', () => {
		assert.equal(lib.verifySignature(SECRET, sign(SECRET, now, body), `${body} `, now), false);
		assert.equal(lib.verifySignature(`whsec_${'cd'.repeat(32)}`, sign(SECRET, now, body), body, now), false);
		assert.equal(lib.verifySignature(SECRET, sign(SECRET, now - 301, body), body, now), false);
		for (const header of [undefined, '', 'v1=abc', `t=${now}`, `t=x,v1=${'0'.repeat(64)}`]) {
			assert.equal(lib.verifySignature(SECRET, header, body, now), false, String(header));
		}
		assert.equal(lib.verifySignature('', sign('', now, body), body, now), false);
	});
});

describe('helpers', () => {
	it('builds Idempotency-Keys the API accepts, the same for a retry of the same item', () => {
		const key = lib.idempotencyKey('exec-42', 'node-1234-5678-abcd', 3);
		assert.match(key, /^[A-Za-z0-9_.:-]{1,100}$/);
		assert.equal(key, lib.idempotencyKey('exec-42', 'node-1234-5678-abcd', 3));
		assert.notEqual(key, lib.idempotencyKey('exec-42', 'node-1234-5678-abcd', 4));
		assert.match(lib.idempotencyKey(undefined, 'a/b c', 0), /^n8n:manual:abc:0$/);
		assert.ok(lib.idempotencyKey('x'.repeat(200), 'y'.repeat(200), 1).length <= 100);
	});

	it('reads base URLs, fields, chunks and API errors', () => {
		assert.equal(lib.normalizeBaseUrl(' https://app.example.com// '), 'https://app.example.com');
		assert.equal(lib.normalizeBaseUrl(''), 'https://roboflows.studio');
		assert.deepEqual(lib.fieldsToData({ field: [{ column: ' total ', value: '25' }, { column: '', value: 'x' }] }), { total: '25' });
		assert.deepEqual(lib.fieldsToData(undefined), {});
		assert.deepEqual(lib.chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
		assert.deepEqual(lib.apiProblem({ response: { body: '{"error":"NOT_FOUND","message":"No such order."}' } }), {
			code: 'NOT_FOUND',
			message: 'No such order.',
		});
		assert.equal(lib.apiProblem(new Error('x')), null);
		assert.equal(lib.statusOf({ httpCode: '409' }), 409);
		assert.equal(lib.statusOf({}), 0);
	});

	it('offers every event the API accepts for webhooks', () => {
		assert.deepEqual([...lib.EVENT_TYPES].sort(), [
			'comment.received',
			'conversation.bot_flagged',
			'conversation.handed_back',
			'conversation.taken_over',
			'credits.low',
			'message.received',
			'message.reply_needed',
			'message.sent',
			'order.created',
			'order.updated',
			'ticket.created',
			'ticket.updated',
		]);
	});

	it('the credential sends the key as a Bearer token and tests it with /me', () => {
		const credential = new RoboFlowApi();
		assert.equal(credential.authenticate.properties.headers.Authorization, '=Bearer {{$credentials.apiKey}}');
		assert.equal(credential.test.request.url, '/me');
		assert.equal(credential.properties.find((p) => p.name === 'apiKey').typeOptions.password, true);
	});
});

describe('RoboFlow Trigger', () => {
	const hooks = new RoboFlowTrigger().webhookMethods.default;
	const params = { events: ['order.created', 'ticket.created'] };

	it('adds its webhook when the workflow is published and keeps the secret', async () => {
		const ctx = context({
			params,
			routes: { 'POST /webhooks': () => ({ id: 'h1', signing_secret: SECRET }) },
		});
		assert.equal(await hooks.create.call(ctx), true);
		assert.deepEqual(ctx.calls[0].body, {
			url: 'https://n8n.example.com/webhook/abc/webhook',
			events: ['order.created', 'ticket.created'],
			name: 'n8n: Orders to Sheets',
		});
		assert.deepEqual(ctx.staticData, { webhookId: 'h1', signingSecret: SECRET });
	});

	it('keeps a matching webhook, replaces a changed one and forgets a removed one', async () => {
		const url = 'https://n8n.example.com/webhook/abc/webhook';
		const same = context({
			params,
			staticData: { webhookId: 'h1', signingSecret: SECRET },
			routes: { 'GET /webhooks/h1': () => ({ id: 'h1', url, events: ['ticket.created', 'order.created'] }) },
		});
		assert.equal(await hooks.checkExists.call(same), true);

		let deleted = false;
		const changed = context({
			params,
			staticData: { webhookId: 'h1', signingSecret: SECRET },
			routes: {
				'GET /webhooks/h1': () => ({ id: 'h1', url, events: ['order.created'] }),
				'DELETE /webhooks/h1': () => ((deleted = true), ''),
			},
		});
		assert.equal(await hooks.checkExists.call(changed), false);
		assert.equal(deleted, true);
		assert.deepEqual(changed.staticData, {});

		const gone = context({ params, staticData: { webhookId: 'h1', signingSecret: SECRET } });
		assert.equal(await hooks.checkExists.call(gone), false);
		assert.equal(await hooks.delete.call(context({ staticData: { webhookId: 'h1' } })), true);
	});

	const webhookCall = (headers, rawBody, staticData = { webhookId: 'h1', signingSecret: SECRET }) => {
		const sent = {};
		const response = {
			status: (code) => ((sent.status = code), response),
			json: (body) => ((sent.body = body), response),
		};
		const ctx = context({
			params,
			staticData,
			extra: {
				getRequestObject: () => ({ rawBody: Buffer.from(rawBody, 'utf8') }),
				getResponseObject: () => response,
				getHeaderData: () => headers,
				getBodyData: () => JSON.parse(rawBody),
			},
		});
		return { ctx, sent };
	};

	it('starts the workflow only for signed calls of the chosen events', async () => {
		const trigger = new RoboFlowTrigger();
		const t = Math.floor(Date.now() / 1000);
		const body = JSON.stringify({ id: 'evt_1', type: 'order.created', data: { number: 'A-1' } });

		const ok = webhookCall({ 'x-roboflow-signature': sign(SECRET, t, body) }, body);
		const started = await trigger.webhook.call(ok.ctx);
		assert.equal(started.workflowData[0][0].json.data.number, 'A-1');

		const forged = webhookCall({ 'x-roboflow-signature': sign(`whsec_${'00'.repeat(32)}`, t, body) }, body);
		assert.deepEqual(await trigger.webhook.call(forged.ctx), { noWebhookResponse: true });
		assert.equal(forged.sent.status, 401);

		const ping = JSON.stringify({ id: 'evt_2', type: 'test.ping', data: {} });
		const other = webhookCall({ 'x-roboflow-signature': sign(SECRET, t, ping) }, ping);
		assert.deepEqual(await trigger.webhook.call(other.ctx), { noWebhookResponse: true });
		assert.deepEqual(other.sent, { status: 200, body: { received: true, ignored: true } });

		const noSecret = webhookCall({ 'x-roboflow-signature': sign(SECRET, t, body) }, body, {});
		await trigger.webhook.call(noSecret.ctx);
		assert.equal(noSecret.sent.status, 401);
	});
});

describe('RoboFlow Poll Trigger', () => {
	const poll = new RoboFlowPollTrigger();
	const params = { events: ['ticket.created', 'order.created'] };

	it('starts from now on the first check, then returns every new event and moves the cursor', async () => {
		const staticData = {};
		const first = context({ params, staticData, routes: { 'GET /events': () => ({ events: [], next_cursor: 'c1_10_0', has_more: false }) } });
		assert.equal(await poll.poll.call(first), null);
		assert.deepEqual(first.calls[0].qs, { after: 'latest', types: 'order.created,ticket.created' });
		assert.deepEqual(staticData, { cursor: 'c1_10_0', types: 'order.created,ticket.created' });

		const pages = {
			c1_10_0: { events: [{ id: 'e1' }, { id: 'e2' }], next_cursor: 'c1_12_0', has_more: true },
			c1_12_0: { events: [{ id: 'e3' }], next_cursor: 'c1_13_0', has_more: false },
		};
		const next = context({ params, staticData, routes: { 'GET /events': (r) => pages[r.qs.after] } });
		const out = await poll.poll.call(next);
		assert.deepEqual(out[0].map((i) => i.json.id), ['e1', 'e2', 'e3']);
		assert.equal(staticData.cursor, 'c1_13_0');

		const quiet = context({ params, staticData, routes: { 'GET /events': () => ({ events: [], next_cursor: 'c1_13_0', has_more: false }) } });
		assert.equal(await poll.poll.call(quiet), null);
	});

	it('starts again from now when the chosen events change', async () => {
		const staticData = { cursor: 'c1_5_0', types: 'order.created' };
		const ctx = context({ params, staticData, routes: { 'GET /events': () => ({ events: [{ id: 'old' }], next_cursor: 'c1_9_0' }) } });
		assert.equal(await poll.poll.call(ctx), null);
		assert.equal(ctx.calls[0].qs.after, 'latest');
		assert.equal(staticData.cursor, 'c1_9_0');
	});

	it('shows one stored event in a test run without moving the cursor', async () => {
		const staticData = { cursor: 'c1_5_0', types: 'order.created,ticket.created' };
		const ctx = context({
			params,
			staticData,
			mode: 'manual',
			routes: { 'GET /events': () => ({ events: [{ id: 'e1' }, { id: 'e2' }], next_cursor: 'c1_9_0' }) },
		});
		const out = await poll.poll.call(ctx);
		assert.deepEqual(out[0].map((i) => i.json.id), ['e2']);
		assert.equal(staticData.cursor, 'c1_5_0');
	});
});

describe('RoboFlow actions', () => {
	const node = new RoboFlow();

	it('sends a message once per item with an Idempotency-Key', async () => {
		const ctx = context({
			params: { resource: 'conversation', operation: 'sendMessage', conversationId: ' conv-1 ', text: 'مرحبا' },
			items: [{ json: {} }, { json: {} }],
			routes: { 'POST /conversations/conv-1/messages': (r) => ({ status: 'queued', text: r.body.text }) },
		});
		const [out] = await node.execute.call(ctx);
		assert.equal(out.length, 2);
		assert.deepEqual(out[1].pairedItem, { item: 1 });
		assert.deepEqual(ctx.calls[0].body, { text: 'مرحبا' });
		assert.equal(ctx.calls[0].url, `${BASE}/api/engine/v1/conversations/conv-1/messages`);
		assert.notEqual(ctx.calls[0].headers['Idempotency-Key'], ctx.calls[1].headers['Idempotency-Key']);
	});

	it('creates and updates orders and tickets with fields and status', async () => {
		const create = context({
			params: {
				resource: 'ticket',
				operation: 'create',
				fields: { field: [{ column: 'subject', value: 'Late delivery' }] },
				additionalFields: { status: 'Open', conversationId: 'conv-1' },
			},
			routes: { 'POST /tickets': () => ({ number: 'T-1' }) },
		});
		await node.execute.call(create);
		assert.deepEqual(create.calls[0].body, { data: { subject: 'Late delivery' }, status: 'Open', conversation_id: 'conv-1' });
		assert.ok(create.calls[0].headers['Idempotency-Key']);

		const update = context({
			params: { resource: 'order', operation: 'update', number: 'A-7', fields: {}, additionalFields: { status: 'Delivered', conversationId: 'conv-1' } },
			routes: { 'PATCH /orders/A-7': () => ({ number: 'A-7' }) },
		});
		await node.execute.call(update);
		assert.deepEqual(update.calls[0].body, { data: {}, status: 'Delivered' });

		const empty = context({ params: { resource: 'order', operation: 'update', number: 'A-7', fields: {}, additionalFields: {} } });
		await assert.rejects(node.execute.call(empty), /at least one field or a status/);
	});

	it('passes the API error message on', async () => {
		const ctx = context({
			params: { resource: 'order', operation: 'get', number: 'A-404' },
			routes: {
				'GET /orders/A-404': () => {
					throw Object.assign(new Error('Request failed'), {
						httpCode: '404',
						response: { status: 404, body: { error: 'NOT_FOUND', message: 'No such order.' } },
					});
				},
			},
		});
		await assert.rejects(node.execute.call(ctx), /No such order\./);
	});

	it('upserts sheet rows: maps input fields to writable columns and sends 500 rows per call', async () => {
		const sheets = {
			sheets: [
				{
					slug: 'products',
					name: 'Products',
					bulk_writable: true,
					columns: [
						{ key: 'sku', name: 'SKU', type: 'text', required: true, read_only: false },
						{ key: 'stock', name: 'Stock', type: 'number', required: false, read_only: false },
						{ key: 'id', name: 'ID', type: 'text', required: false, read_only: true },
					],
				},
			],
		};
		const items = Array.from({ length: 501 }, (_, i) => ({ json: { sku: `P-${i}`, stock: i, id: 'x', extra: true } }));
		const ctx = context({
			params: { resource: 'sheet', operation: 'upsert', sheet: 'products', key: 'sku', mapping: 'auto', createMissing: false },
			items,
			routes: {
				'GET /sheets': () => sheets,
				'POST /sheets/products/rows:upsert': (r) => ({ updated: r.body.rows.length }),
			},
		});
		const [out] = await node.execute.call(ctx);
		const posts = ctx.calls.filter((c) => c.method === 'POST');
		assert.deepEqual(posts.map((c) => c.body.rows.length), [500, 1]);
		assert.deepEqual(posts[0].body.rows[0], { sku: 'P-0', stock: 0 });
		assert.equal(posts[0].body.create_missing, false);
		assert.equal(out.length, 2);
		assert.equal(out[1].pairedItem[0].item, 500);
	});

	it('lists only bulk-writable sheets and writable columns', async () => {
		const ctx = context({
			params: { sheet: 'orders', resource: 'order' },
			routes: {
				'GET /sheets': () => ({
					sheets: [
						{ slug: 'products', name: 'Products', bulk_writable: true, columns: [] },
						{
							slug: 'orders',
							name: 'Orders',
							bulk_writable: false,
							columns: [
								{ key: 'order_number', name: 'Order', type: 'text', read_only: true },
								{ key: 'total', name: 'Total', type: 'number', read_only: false },
								{ key: 'status', name: 'Status', type: 'select', read_only: false, options: ['New', 'Done'] },
							],
						},
					],
				}),
			},
		});
		const methods = node.methods.loadOptions;
		assert.deepEqual((await methods.getSheets.call(ctx)).map((o) => o.value), ['products']);
		assert.deepEqual((await methods.getRecordColumns.call(ctx)).map((o) => o.value), ['total']);
		assert.deepEqual((await methods.getRecordStatuses.call(ctx)).map((o) => o.value), ['New', 'Done']);
		assert.deepEqual((await methods.getSheetColumns.call(ctx)).map((o) => o.value), ['total', 'status']);
	});
});
