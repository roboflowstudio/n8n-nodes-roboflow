# Changelog

## 0.1.0

First version.

- RoboFlow Studio API credential (project API key, tested with `/me`).
- RoboFlow Studio Trigger: adds and removes its own signed webhook; signature and age checked on every call.
- RoboFlow Studio Poll Trigger: new events on a schedule, for n8n that RoboFlow cannot reach.
- RoboFlow Studio: conversations (get, send message, take over, hand back), orders and tickets (create, get, update), sheet rows (create or update); usable as an AI Agent tool.
