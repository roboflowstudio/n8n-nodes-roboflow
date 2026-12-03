import type { INodeProperties } from 'n8n-workflow';

export const resourceProperty: INodeProperties = {
	displayName: 'Resource',
	name: 'resource',
	type: 'options',
	noDataExpression: true,
	options: [
		{ name: 'Conversation', value: 'conversation' },
		{ name: 'Order', value: 'order' },
		{ name: 'Sheet', value: 'sheet' },
		{ name: 'Ticket', value: 'ticket' },
	],
	default: 'conversation',
};

// ----------------------------------------------------------------------------------------------
// Conversation
// ----------------------------------------------------------------------------------------------

export const conversationOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['conversation'] } },
	options: [
		{
			name: 'Get',
			value: 'get',
			description: 'Get a chat: channel, contact and whether the AI or a person answers',
			action: 'Get a conversation',
		},
		{
			name: 'Hand Back',
			value: 'handBack',
			description: 'Give the chat back to the AI',
			action: 'Hand a conversation back to the AI',
		},
		{
			name: 'Send Message',
			value: 'sendMessage',
			description: 'Send a text message to the customer. The AI keeps answering.',
			action: 'Send a message in a conversation',
		},
		{
			name: 'Take Over',
			value: 'takeOver',
			description: 'Pause the AI in this chat so a person can answer',
			action: 'Take over a conversation',
		},
	],
	default: 'get',
};

export const conversationFields: INodeProperties[] = [
	{
		displayName: 'Conversation ID',
		name: 'conversationId',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. {{ $json.data.conversation_id }}',
		displayOptions: { show: { resource: ['conversation'] } },
		description: 'The ID of the chat. Events carry it as data.conversation_id.',
	},
	{
		displayName: 'Text',
		name: 'text',
		type: 'string',
		required: true,
		default: '',
		typeOptions: { rows: 4 },
		displayOptions: { show: { resource: ['conversation'], operation: ['sendMessage'] } },
		description: 'The message to send. Text only.',
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: { show: { resource: ['conversation'], operation: ['takeOver'] } },
		options: [
			{
				displayName: 'Minutes',
				name: 'minutes',
				type: 'number',
				default: 30,
				typeOptions: { minValue: 5, maxValue: 1440 },
				description: 'How long the AI stays paused before it answers again (5 to 1440)',
			},
		],
	},
];

// ----------------------------------------------------------------------------------------------
// Order and ticket
// ----------------------------------------------------------------------------------------------

const recordOperations = (resource: 'order' | 'ticket'): INodeProperties => ({
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: [resource] } },
	options: [
		{ name: 'Create', value: 'create', description: `Add a ${resource} to the ${resource}s sheet`, action: `Create a ${resource}` },
		{ name: 'Get', value: 'get', description: `Get a ${resource} by its number`, action: `Get a ${resource}` },
		{ name: 'Update', value: 'update', description: `Change the cells or the status of a ${resource}`, action: `Update a ${resource}` },
	],
	default: 'create',
});

export const orderOperations = recordOperations('order');
export const ticketOperations = recordOperations('ticket');

export const recordFields: INodeProperties[] = [
	{
		displayName: 'Number',
		name: 'number',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. {{ $json.data.number }}',
		displayOptions: { show: { resource: ['order', 'ticket'], operation: ['get', 'update'] } },
		description: 'The order or ticket number shown in the sheet',
	},
	{
		displayName: 'Fields',
		name: 'fields',
		type: 'fixedCollection',
		placeholder: 'Add Field',
		typeOptions: { multipleValues: true },
		default: {},
		displayOptions: { show: { resource: ['order', 'ticket'], operation: ['create', 'update'] } },
		description: 'The cells to write, by column',
		options: [
			{
				displayName: 'Field',
				name: 'field',
				values: [
					{
						displayName: 'Column Name or ID',
						name: 'column',
						type: 'options',
						typeOptions: { loadOptionsMethod: 'getRecordColumns', loadOptionsDependsOn: ['resource'] },
						default: '',
						description:
							'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
					},
					{
						displayName: 'Value',
						name: 'value',
						type: 'string',
						default: '',
					},
				],
			},
		],
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: { resource: ['order', 'ticket'], operation: ['create', 'update'] } },
		options: [
			{
				displayName: 'Conversation ID',
				name: 'conversationId',
				type: 'string',
				default: '',
				description: 'Link the new record to this chat (create only)',
			},
			{
				displayName: 'Status Name or ID',
				name: 'status',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getRecordStatuses', loadOptionsDependsOn: ['resource'] },
				default: '',
				description:
					'One of the status options of the sheet. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
		],
	},
];

// ----------------------------------------------------------------------------------------------
// Sheet
// ----------------------------------------------------------------------------------------------

export const sheetOperations: INodeProperties = {
	displayName: 'Operation',
	name: 'operation',
	type: 'options',
	noDataExpression: true,
	displayOptions: { show: { resource: ['sheet'] } },
	options: [
		{
			name: 'Create or Update',
			value: 'upsert',
			description: 'Create a new record, or update the current one if it already exists (upsert)',
			action: 'Create or update sheet rows',
		},
	],
	default: 'upsert',
};

export const sheetFields: INodeProperties[] = [
	{
		displayName: 'Sheet Name or ID',
		name: 'sheet',
		type: 'options',
		required: true,
		typeOptions: { loadOptionsMethod: 'getSheets' },
		default: '',
		displayOptions: { show: { resource: ['sheet'], operation: ['upsert'] } },
		description:
			'Orders and tickets are written one at a time with their own resource. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	{
		displayName: 'Key Column Name or ID',
		name: 'key',
		type: 'options',
		required: true,
		typeOptions: { loadOptionsMethod: 'getSheetColumns', loadOptionsDependsOn: ['sheet'] },
		default: '',
		displayOptions: { show: { resource: ['sheet'], operation: ['upsert'] } },
		description:
			'The column that identifies a row, for example a product code. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	{
		displayName: 'Mapping',
		name: 'mapping',
		type: 'options',
		noDataExpression: true,
		options: [
			{
				name: 'Map Input Fields Automatically',
				value: 'auto',
				description: 'Each input item is one row; fields named like a column key are written, the rest are skipped',
			},
			{ name: 'Define Below', value: 'manual', description: 'Pick the columns and their values for each row' },
		],
		default: 'auto',
		displayOptions: { show: { resource: ['sheet'], operation: ['upsert'] } },
	},
	{
		displayName: 'Columns',
		name: 'columns',
		type: 'fixedCollection',
		placeholder: 'Add Column',
		typeOptions: { multipleValues: true },
		default: {},
		displayOptions: { show: { resource: ['sheet'], operation: ['upsert'], mapping: ['manual'] } },
		options: [
			{
				displayName: 'Field',
				name: 'field',
				values: [
					{
						displayName: 'Column Name or ID',
						name: 'column',
						type: 'options',
						typeOptions: { loadOptionsMethod: 'getSheetColumns', loadOptionsDependsOn: ['sheet'] },
						default: '',
						description:
							'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
					},
					{
						displayName: 'Value',
						name: 'value',
						type: 'string',
						default: '',
					},
				],
			},
		],
	},
	{
		displayName: 'Add Missing Rows',
		name: 'createMissing',
		type: 'boolean',
		default: true,
		displayOptions: { show: { resource: ['sheet'], operation: ['upsert'] } },
		description: 'Whether to add rows whose key is not in the sheet yet. Off: only existing rows are updated.',
	},
];
