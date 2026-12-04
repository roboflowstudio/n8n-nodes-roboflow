# Changelog

## 0.2.1

- Errors from RoboFlow now show RoboFlow's own reason in n8n (for example which scope the API key is missing) instead of n8n's generic "Forbidden - perhaps check your credentials?".

## 0.2.0

- Removed the RoboFlow Studio Poll Trigger. RoboFlow no longer offers pulling events (`GET /v1/events` and the "Read events" key scope are gone): RoboFlow calls n8n with signed webhooks, so n8n must be reachable from the internet (n8n Cloud or a server with a public https address). Use the RoboFlow Studio Trigger instead.
- First release published with npm trusted publishing (OIDC): no npm token in the repository.

## 0.1.1

First published version. The 0.1.0 tag was never published: npm needs a new package to be marked public before it signs it with provenance, so `publishConfig` now sets `access: public` and `provenance: true`.

## 0.1.0 (not published)

First version.

- RoboFlow Studio API credential (project API key, tested with `/me`).
- RoboFlow Studio Trigger: adds and removes its own signed webhook; signature and age checked on every call.
- RoboFlow Studio Poll Trigger: new events on a schedule, for n8n that RoboFlow cannot reach.
- RoboFlow Studio: conversations (get, send message, take over, hand back), orders and tickets (create, get, update), sheet rows (create or update); usable as an AI Agent tool.
