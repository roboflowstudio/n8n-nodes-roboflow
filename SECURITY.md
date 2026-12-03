# Security Policy

## Reporting a problem

Please do not open a public issue for a security problem.

- Use **Report a vulnerability** on this repository's Security tab (GitHub private vulnerability reporting), or
- email business@roboflows.studio.

Include what you found, how to reproduce it and the package version. We answer within a few working days and tell you when a fix is released.

## Supported versions

Only the latest published version gets security fixes.

## How the nodes handle secrets

- The API key is stored in an n8n credential (encrypted by n8n) and sent only as `Authorization: Bearer` to the RoboFlow address in that credential.
- The RoboFlow Studio Trigger keeps its webhook's signing secret in the workflow's static data and refuses any call whose `x-roboflow-signature` does not match or is older than five minutes.
- The package has no runtime dependencies.
