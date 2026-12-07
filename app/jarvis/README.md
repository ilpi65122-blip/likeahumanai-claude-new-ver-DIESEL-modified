# JARVIS (VPS 2) — milestone 4

JARVIS is a separate program (`npm run jarvis`). In production it would run on its own server (VPS 2). It has **no
database access**: everything it reads or writes goes through the platform's scoped service API under `/jarvis/v1`,
authorised by a service token. Humans decide; JARVIS only prepares tasks and drafts and delivers what a person approved.

By default everything here is a **simulation**: the mailbox is a folder on this computer, no real email is read or sent,
and the checks are plain rules (no outside AI). All people, companies and amounts are fictional (case `DGT-2027-027`).

**Real email (optional, owner's go 7 December 2026).** With `JARVIS_MAIL_MODE=gmail` in `app/.env`, JARVIS reads and sends
through one real Gmail mailbox (IMAP and SMTP with a Google app password; `src/gmail.ts`). It reads only inbox mail
matching `JARVIS_GMAIL_FILTER` (default "DGT" in the subject) from the day it is switched on, and only adds the label
`JARVIS-processed`. Sending is a second switch, `JARVIS_GMAIL_SEND`: `off` (default; approved messages stay simulated),
`test` (only to the JARVIS mailbox) or `live` (only to addresses on `JARVIS_SEND_ALLOWLIST`). A person still approves
every message on the platform. Each message carries a Message-ID made from its notification ID, and JARVIS searches
Gmail for it before any retry, so nothing is sent twice. Setup for Windows: `app/SETUP-WINDOWS.md`, section 5f.
`npm run jarvis:check-gmail` tries the login without sending anything.

## What it does

| Agent | Reads | Produces |
|---|---|---|
| Inbox agent | `.jarvis/mailbox/inbox/*.json` (simulated emails) | Sends each email and its attachments to the platform. The platform matches the sender to a named account with access to the one case ID in the subject; anything else goes to **manual review** with a reason. |
| Document agent | Offer revisions and emailed attachments, via the API | Checks a specification sheet (readable PDF, case ID, sulfur limit, quantity) and compares a new revision with the earlier one. Findings go into a task and a draft for the reviewer. |
| Operations agent | Committed case events | Hand-over notes and "queue clear" tasks when the case moves on. Acts only if the event's case version is still current. |
| Delivery | Approved notifications | Sends to the simulated provider (`.jarvis/mailbox/sent`). Before each send it looks the message up by its notification ID, so a retry never sends twice. Failed sends wait twice as long each time, then stop as "gave up" for the operator to retry. |

## Safety rules (tested)

- Events are acknowledged only after they were handled. If JARVIS stops in between, the event comes again on restart;
  unique keys on tasks, drafts and notifications mean it changes nothing twice.
- A draft is sent only after a named reviewer approves it on the platform. At approval the platform checks again that
  the recipient still has access to the case; if not, the draft is blocked.
- JARVIS cannot award, sign, accept delivery, confirm payment, admit a company or change bank details.
- The trade desk keeps working when JARVIS is stopped. The JARVIS page then shows it as offline.

## Run

See `app/SETUP-WINDOWS.md`, section 5d. In short, two windows:

```powershell
npm run dev       # window 1: the platform on http://localhost:3000
npm run jarvis    # window 2: JARVIS; its mailbox page is on http://localhost:3100
```

Settings are in `app/.env.example` (JARVIS section). The service token is created by the platform on first start at
`app/.jarvis/service-token`; JARVIS reads it from there. Never commit it.

## Files

- `src/main.ts` start-up; `src/worker.ts` the loop (heartbeat, inbox, events, acknowledgement).
- `src/agents.ts` the three agents and delivery; `src/checks.ts` sheet checks and revision comparison; `src/pdf.ts` PDF text.
- `src/provider.ts` the mailbox interface and the simulated mailbox (inbox, processed, sent, failure modes); `src/gmail.ts`
  the real Gmail mailbox; `src/check-gmail.ts` the login check; `src/page.ts` the local page (simulated or Gmail).
- `src/api.ts` the client for the platform's `/jarvis/v1` API. The contract is in `app/docs/api-contract.md`, "Milestone 4".
