<p align="center">
  <img src="icons/roboflow.svg" width="96" height="96" alt="RoboFlow Studio">
</p>

<h1 align="center">n8n-nodes-roboflowstudio</h1>

<p align="center">
  <a href="https://www.npmjs.com/package/n8n-nodes-roboflowstudio"><img src="https://img.shields.io/npm/v/n8n-nodes-roboflowstudio?label=npm" alt="npm version"></a>
  <a href="https://github.com/roboflowstudio/n8n-nodes-roboflowstudio/actions/workflows/ci.yml"><img src="https://github.com/roboflowstudio/n8n-nodes-roboflowstudio/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
</p>

The official [n8n](https://n8n.io/) community nodes for [RoboFlow Studio](https://roboflows.studio), the AI customer-service platform for WhatsApp, Instagram and Facebook.

Use them to start workflows when an order, ticket or message arrives, to answer customers from n8n, and to keep your RoboFlow sheets up to date.

- [Nodes](#nodes)
- [Installation](#installation)
- [Credentials](#credentials)
- [Which trigger to use](#which-trigger-to-use)
- [Operations](#operations)
- [Compatibility](#compatibility)
- [Development](#development)
- [Security](#security)

## Nodes

| Node | What it does |
|---|---|
| **RoboFlow Studio Trigger** | Starts the workflow the moment an event happens. RoboFlow calls n8n, so n8n must have a public https address. The node adds its webhook in RoboFlow when you publish the workflow and removes it when you unpublish it. Every call is checked with its signature. |
| **RoboFlow Studio Poll Trigger** | Checks RoboFlow for new events on a schedule you choose. Works anywhere, n8n on your own computer included. |
| **RoboFlow Studio** | Gets and answers chats, creates and updates orders and tickets, and writes rows to sheets. It can also be used as a tool by an n8n AI Agent. |

Events: Order Created, Order Updated, Ticket Created, Ticket Updated, Message Received, Message Reply Needed, Message Sent, Conversation Taken Over, Conversation Handed Back, Conversation Flagged as Bot, Comment Received, Credits Low.

## Installation

**From the nodes panel** (n8n Cloud and self-hosted, once n8n has verified the package): open a workflow, click **+**, search for "RoboFlow Studio" and click **Install** under **More from the community**. Only the instance owner or an admin can install.

**By package name** (self-hosted n8n):

1. Current n8n only installs verified packages by default, so **Settings → Community nodes** shows no **Install** button. To allow this package before it is verified, set `N8N_UNVERIFIED_PACKAGES_ENABLED=true` and restart n8n.
2. Open **Settings → Community nodes → Install**, enter `n8n-nodes-roboflowstudio`, tick the risk notice and click **Install**.

See the n8n [community nodes guide](https://docs.n8n.io/integrations/community-nodes/installation/).

## Credentials

1. In RoboFlow open **Integrations → API keys → Create key**. The key is shown once; copy it.
2. Tick only what the workflow needs:

   | To use | Tick |
   |---|---|
   | RoboFlow Studio Trigger | Add and remove webhooks |
   | RoboFlow Studio Poll Trigger | Read events |
   | Get a conversation, order or ticket; the sheet lists | Read the project |
   | Send Message | Send messages |
   | Take Over, Hand Back | Take over and hand back chats |
   | Create or update orders | Create and edit orders |
   | Create or update tickets | Create and edit tickets |
   | Create or Update sheet rows | Update sheet rows |

3. In n8n create a **RoboFlow Studio API** credential and paste the key. Keep the Base URL as it is. **Test** shows the project the key belongs to.

Revoking the key in RoboFlow stops every workflow that uses it.

## Which trigger to use

| Your n8n | Use |
|---|---|
| n8n Cloud | RoboFlow Studio Trigger |
| n8n on a server with a public https address | RoboFlow Studio Trigger |
| n8n on your own computer, or behind a firewall | RoboFlow Studio Poll Trigger |

RoboFlow refuses webhook addresses on a private network (for example `localhost` or `192.168.x.x`); the error says to use the Poll Trigger.

The Poll Trigger starts from the moment the workflow is published; it never replays older events. RoboFlow keeps events for 7 days, so a workflow that was off for longer than that misses the oldest ones.

Webhooks added by the node show on the RoboFlow Integrations page as "Added by the n8n node" and count toward the plan's connection limit. **Message Reply Needed** (n8n answers the customers instead of the AI) is on the Developer and God plans, and one connection per project may use it.

## Operations

**Conversation**: Get · Send Message (text) · Take Over (pause the AI, 5 to 1440 minutes) · Hand Back (to the AI)

**Order** and **Ticket**: Create · Get (by number) · Update (cells and status)

**Sheet**: Create or Update rows. Rows whose key column matches are updated, the others are added (turn off **Add Missing Rows** to only update). Each input item is one row; up to 500 rows go in one call.

Messages, orders and tickets are sent with an `Idempotency-Key`, so if n8n retries the same item RoboFlow returns the first answer instead of sending a second message or adding a second record.

## Compatibility

Built with `@n8n/node-cli` and the n8n nodes API version 1. Use a current n8n release.

## Development

```bash
npm ci
npm test        # build, then the unit tests
npm run lint    # n8n community node rules
npm run dev     # n8n with the nodes loaded, on http://localhost:5678 (needs Docker)
```

Without Docker, run your own n8n with `N8N_DEV_RELOAD=true` and `N8N_USER_FOLDER=~/.n8n-node-cli`, then `npm run dev -- --external-n8n`.

Releases are published to npm from GitHub Actions with provenance (`.github/workflows/publish.yml`) when a version tag is pushed.

## Security

Please report security problems privately; see [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
