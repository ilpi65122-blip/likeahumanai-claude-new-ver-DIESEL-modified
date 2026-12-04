# Test results: milestone 4, JARVIS email intake, attachment checks, drafts, human review and safe retries

Date: 4 December 2026. Branch `m4-jarvis`. All people, companies, emails, prices and dates are fictional. Email is simulated.

## Summary

| Check ("Done when") | Result |
|---|---|
| Every acceptance check of this milestone written as a test and passing | **Yes: 171 new tests, 171 passed, 0 failed** |
| The 538 tests of milestones 1 to 3 still pass (after merging the design restyle from `main`) | **Yes: 538 passed**, none changed |
| All 709 tests on PGlite (default `npm test`) | **709 passed, 0 failed** |
| All 709 tests on real PostgreSQL 16 (`TEST_DATABASE_URL`, `RESTORE_TEST_DATABASE_URL`) | **709 passed, 0 failed** (after one test-setup fix, below) |
| Worker tests with two real processes (platform on a port, JARVIS as a child process) | **21 passed** (part of the 171) |
| `npm run typecheck` | Clean |
| Setup from a fresh clone of `m4-jarvis` | _pending: checker_ |
| Browser at 1440 × 900 and 390 × 844 (touch) | _pending: checker_ |
| Built-in browser on the owner's Windows PC | _pending_ |
| Owner's yes | _pending_ |

## New test files (`app/tests/acceptance/`)

| File | Tests | What it proves |
|---|---|---|
| `m4-service-token-events.test.ts` | 27 | Only the service token opens `/jarvis/v1`; the token opens nothing else (403 on pages, partner API, documents). Events in order, no message contents; ack twice = one ack. JARVIS stopped: the desk still works. |
| `m4-email-intake.test.ts` | 40 | Leon's email with a readable PDF is matched; unknown sender, no or two case IDs, revoked Tom, unrelated Sofia, broker Eva, not-a-PDF, unreadable PDF and > 10 MB go to manual review with a reason. Same message ID twice = one row. Nothing changes the case. Attachment downloads by role. Leon uses the emailed sheet for v2; it cannot be used twice. |
| `m4-tasks-review.test.ts` | 44 | One task and one draft per source, also on replay and two calls at once. Who sees tasks and drafts. Only the reviewer approves; approve twice or at once = one notification. Reject needs a reason. Revoked recipient = blocked, nothing sent. Correction requested on the case page = draft superseded. |
| `m4-delivery-retries.test.ts` | 17 | Attempt keys deduplicate; gave up = failed, shown to Iris only; only Iris retries; delivered once, one audit entry. |
| `m4-worker-restart.test.ts` | 13 | JARVIS stopped right after saving a task, restarted: one task, one draft, each event acknowledged once. Cursor reset and full replay: still one task, one draft, one sent message. Inbox file matched and moved; a dropped duplicate stored once. |
| `m4-worker-delivery.test.ts` | 8 | Provider times out after accepting: the receipt check finds it, nothing sent twice. Provider refuses: gave up after the set tries, Iris retries, one message. |
| `m4-backup-restore.test.ts` | 9 | Backup with SHA-256 manifest; restore into a separate database gives the same status, selected v2, contract versions, document checksums and history; the original is untouched; the copy serves the case (Sofia 403). A changed file is refused and nothing is restored. |
| `m4-pages.test.ts` | 13 | `/jarvis` for Mara and Iris, privacy for Ines, Eva, Sofia; offline badge; case page panel; desk counts. |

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
