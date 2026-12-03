# Changelog

## 0.1.1

First published version. The 0.1.0 tag was never published: npm needs a new package to be marked public before it signs it with provenance, so `publishConfig` now sets `access: public` and `provenance: true`.

## 0.1.0 (not published)

First version.

- RoboFlow Studio API credential (project API key, tested with `/me`).
- RoboFlow Studio Trigger: adds and removes its own signed webhook; signature and age checked on every call.
- RoboFlow Studio Poll Trigger: new events on a schedule, for n8n that RoboFlow cannot reach.
- RoboFlow Studio: conversations (get, send message, take over, hand back), orders and tickets (create, get, update), sheet rows (create or update); usable as an AI Agent tool.
