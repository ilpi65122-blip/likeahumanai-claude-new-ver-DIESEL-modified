# Test results: milestone 4, JARVIS email intake, attachment checks, drafts, human review and safe retries

Date: 4 December 2026. Branch `m4-jarvis`. All people, companies, emails, prices and dates are fictional. Email is simulated.

## Summary

| Check ("Done when") | Result |
|---|---|
| Every acceptance check of this milestone written as a test and passing | **Yes: 178 new tests, 178 passed, 0 failed** |
| The 538 tests of milestones 1 to 3 still pass (after merging the design restyle from `main`) | **Yes: 538 passed**, none changed |
| All 716 tests on PGlite (default `npm test`) | **716 passed, 0 failed** |
| All 716 tests on real PostgreSQL 16 (`TEST_DATABASE_URL`, `RESTORE_TEST_DATABASE_URL`) | **716 passed, 0 failed** (after one test-setup fix, below) |
| Worker tests with two real processes (platform on a port, JARVIS as a child process) | **27 passed** (part of the 178) |
| `npm run typecheck` | Clean |
| Setup from a fresh clone of `m4-jarvis` | **Yes, on Linux** (checker, twice) |
| Browser at 1440 × 900 and 390 × 844 (touch), all 8 accounts | **Yes** (checker, two runs; the second found no problems) |
| Built-in browser on the owner's Windows PC | **Not run**: the owner said to continue without approvals before starting it |
| Owner's yes | **Instruction "continue without asking for approvals", 4 December 2026** |

## New test files (`app/tests/acceptance/`)

| File | Tests | What it proves |
|---|---|---|
| `m4-service-token-events.test.ts` | 27 | Only the service token opens `/jarvis/v1`; the token opens nothing else (403 on pages, partner API, documents). Events in order, no message contents; ack twice = one ack. JARVIS stopped: the desk still works. |
| `m4-email-intake.test.ts` | 40 | Leon's email with a readable PDF is matched; unknown sender, no or two case IDs, revoked Tom, unrelated Sofia, broker Eva, not-a-PDF, unreadable PDF and > 10 MB go to manual review with a reason. Same message ID twice = one row. Nothing changes the case. Attachment downloads by role. Leon uses the emailed sheet for v2; it cannot be used twice. |
| `m4-tasks-review.test.ts` | 44 | One task and one draft per source, also on replay and two calls at once. Who sees tasks and drafts. Only the reviewer approves; approve twice or at once = one notification. Reject needs a reason. Revoked recipient = blocked, nothing sent. Correction requested on the case page = draft superseded. |
| `m4-delivery-retries.test.ts` | 17 | Attempt keys deduplicate; gave up = failed, shown to Iris only; only Iris retries; delivered once, one audit entry. |
| `m4-worker-restart.test.ts` | 13 | JARVIS stopped right after saving a task, restarted: one task, one draft, each event acknowledged once. Cursor reset and full replay: still one task, one draft, one sent message. Inbox file matched and moved; a dropped duplicate stored once. |
| `m4-worker-delivery.test.ts` | 8 | Provider times out after accepting: the receipt check finds it, nothing sent twice. Provider refuses: gave up after the set tries, Iris retries, one message. |
| `m4-backup-restore.test.ts` | 10 | Backup with SHA-256 manifest; restore into a separate database gives the same status, selected v2, contract versions, document checksums and history; the original is untouched; the copy serves the case (Sofia 403). A changed file is refused and nothing is restored. |
| `m4-inbox-robustness.test.ts` | 6 | Added after checker run 1: a broken inbox file or a bad attachment path is set aside with a reason, JARVIS carries on and every event is still acknowledged; a sample copied in by hand is matched; Tom (revoked) gets 403 on the JARVIS page. |
| `m4-pages.test.ts` | 13 | `/jarvis` for Mara and Iris, privacy for Ines, Eva, Sofia; offline badge; case page panel; desk counts. |

## Checker run 1 (fresh clone, Playwright Chromium at 1440 × 900 and 390 × 844 with touch, all 8 accounts)

Everything in the walkthrough worked and every forbidden try was refused. Fixed afterwards:
1. One unusable file in the simulated inbox (a sample JSON copied in by hand) made JARVIS retry it forever and blocked all
   other events while the page said "online". Now such a file goes to `mailbox/rejected` with its reason and JARVIS carries on;
   a hand-copied sample is read like a dropped one. New tests in `m4-inbox-robustness.test.ts`.
2. Tom (revoked) could open `/jarvis` (empty queues, no case data). Now 403.
3. The restored copy showed "JARVIS online" for a minute from the old heartbeat. Now it starts offline.
4. Approving the JARVIS correction draft only sends the message; Mara must still return the offer. The draft card now says so
   and links to "Request missing specification" (which closes the draft by itself).
5. SETUP: port tip no longer suggests 3100 (JARVIS's port); `npm run backup` needs the same port as the app; the mailbox
   folders survive `db:reset`.

Kept as designed: Eva (broker) gets the introduction-only view of the case (200), as in milestone 1. After the award Leon can
get both the platform's own step message and an operator-approved JARVIS handoff reminder; the handoff is a reminder Iris
chooses to send.

## Checker run 2 (fresh clone at b351214)

716 of 716 on PGlite and on PostgreSQL. All four fixes confirmed: hand-copied samples a–d read correctly and three broken
files set aside with reasons while JARVIS carried on; Tom 403 on `/jarvis`; the restored copy shows JARVIS offline; the
correction draft note links to the case page. Full walkthrough and every forbidden try passed again at both sizes.
Cosmetic only: the mailbox page's "Handed to the platform" list shows a re-dropped email as a second line (the database stores it once).

## Fix found by the PostgreSQL run

`m4-backup-restore.test.ts`: with `RESTORE_TEST_DATABASE_URL` set, the "tampered backup" test reused the database the earlier
restore had filled, so it found one case where it expected none. The test now gives each restore target its own empty schema.
The app code did not change.

## Which database each run used

| Run | Database |
|---|---|
| `npm test` (default) | **PGlite**, a fresh in-memory database per test file |
| `TEST_DATABASE_URL=... RESTORE_TEST_DATABASE_URL=... npx vitest run` | **PostgreSQL 16** in the build container |

The "two at once" tests (two approvals, two task saves) give exactly one result on both; on PGlite the requests are
serialized by its single connection, on PostgreSQL they really race.

## What is real and what is simulated

- Real (database-backed, tested): service token, event queue and acknowledgements, tasks, drafts, review, notifications,
  delivery attempts, manual review, audit entries, backup and isolated restore with checksums.
- Simulated: the mailbox (a folder on this computer), the mail provider and its failures, all emails and attachments.
  No real email is read or sent. The checks are plain rules; no outside AI is used.
