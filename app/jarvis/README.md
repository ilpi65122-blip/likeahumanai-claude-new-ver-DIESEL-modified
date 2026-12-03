# JARVIS (VPS 2) — not built yet

JARVIS is milestone 4 (`Diesel-Global-Trading-2027/CLAUDE-PROJECT-INSTRUCTIONS.txt`). It will be a separately
deployable service with no direct database access. It will read events from the platform through a scoped API and event
queue and create tasks and drafts for a human reviewer.

What milestone 1 already prepares on the platform side (`app/platform`):

- `outbox_events`: every outbound message is written in the same database transaction as the state change and its
  audit entry, with event ID, case ID, entity version and type. In milestone 1 every message stays `preview_only`
  (shown at `/dev/outbox`), because live messaging is disabled until the owner authorizes it.
- `audit_log`: actor, time, reason, prior and new state and case version for each transition.
