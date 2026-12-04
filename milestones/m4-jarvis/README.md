# Milestone 4: JARVIS email intake, attachment checks, drafts, human review and safe retries

Finished job, merged on 4 December 2026 on the owner's instruction to continue without asking for approvals (no run on the
owner's PC). Its prompt file, with "Result" and "What was decided" filled in, is [`instruction.md`](instruction.md) in this folder.

| File | What |
|---|---|
| `TEST-RESULTS.md` | Every test file with counts, which database it ran on, both checker runs, and what is simulated or untested |
| `../../app/SETUP-WINDOWS.md` | PowerShell steps; section 5d walks through this milestone, with backup and restore |
| `../../app/docs/api-contract.md` | Routes, permissions and records (section "Milestone 4") |
| `../../app/jarvis/README.md` | The JARVIS program: agents, safety rules, how to run it |

What works: JARVIS runs as a second program next to the platform and talks to it only through a scoped API with a service
token. It reads simulated emails from a local mailbox folder: Leon's email with the specification PDF is matched to
`DGT-2027-027`, anything unclear goes to Iris's manual review. It checks attachments and revisions and writes findings and
drafts linked to their sources; each draft waits for one named person on the new JARVIS screen, who approves, edits or rejects
it. Approved messages are delivered once by the simulated provider, also after a crash, a replay, a double click or a provider
timeout; failures wait for Iris to retry. `npm run backup` and `npm run restore` copy the database and evidence files and open
the case in a separate copy. Nothing real is sent.

Next milestone (owner's choice): the order in `Diesel-Global-Trading-2027/CLAUDE-PROJECT-INSTRUCTIONS.txt`.
