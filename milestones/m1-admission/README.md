# Milestone 1: company admission and partner sign-in

The prompt file for this milestone is `instruction.md`. While the job is open it is at the top of the repo.
After the owner's yes it moves here, to `milestones/m1-admission/instruction.md`, with "Result" and "What was decided" filled in.

| File | What |
|---|---|
| `TEST-RESULTS.md` | Every test with passed / failed / not run, which database it ran on, browser checks, and what is simulated or untested |
| `../../app/SETUP-WINDOWS.md` | PowerShell steps from a fresh clone to the app in the browser, tests and demo reset |
| `../../app/docs/api-contract.md` | Routes, accounts and what each may do |
| `../../app/` | The app: `platform/` (VPS 1: site, API, database, permissions), `jarvis/` (VPS 2, not built yet), `tests/` |

What works: a company applies on the public site; Iris Chen (operator) approves it or rejects it with a reason;
the applicant corrects and resubmits through a private status link; Iris creates a named invitation (one person, one
company, optional case access); the invited person accepts it from the local message preview, sets a password and is
signed in; every partner sees only what their membership, case access and role permit. Case `DGT-2027-027` is seeded at
"Offer under review". States pending, approved, rejected and revoked are shown for applications, companies, memberships
and invitations.
