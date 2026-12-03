# Instruction: Milestone 1, company admission and partner sign-in

Read this file first. You are a new Claude session. You have not seen the chat
that wrote this file. Follow CLAUDE.md for who does what, and
`Diesel-Global-Trading-2027/CLAUDE.md` for the business rules.

## Task
Build Diesel Global Trading 2027 (DGT) up to its first working milestone, as a runnable app
on my Windows PC:
1. A company applies on the public site.
2. An operator (Iris Chen, DGT) approves it, or rejects it with a reason.
3. A rejected applicant corrects the application and resubmits it.
4. After approval, the operator creates a named partner invitation; the invited person signs in.
5. Signed in, a partner sees and does only what their company membership, case access and role permit.
Show the states pending, approved, rejected and revoked.
This is the "First deliverable" in `Diesel-Global-Trading-2027/CLAUDE-PROJECT-INSTRUCTIONS.txt`
and step 1 of "MVP build order" in `Diesel-Global-Trading-2027/CLAUDE.md`. Later milestones
(RFQs and offers, cargo dossier, JARVIS) are not part of this job.
Work on your own without stopping to ask.
Anything not decided here: you decide, and note it in your final message.

## Sources
All in `Diesel-Global-Trading-2027/` (paths below start there):
- `CLAUDE-PROJECT-INSTRUCTIONS.txt`: what to build, the order of milestones, what to deliver. Source for scope.
- `CLAUDE.md`: business rules, people and permissions, workflow, two-server design, data model,
  acceptance tests. Source for rules, sample data and tests. (It also loads through the top CLAUDE.md.)
- `Diesel-Business-Blueprint.html`: the existing dashboard prototype. Source for design,
  wording, screens and the case `DGT-2027-027`. Skip the embedded image data when reading it.
- `PDF/DGT-Blueprint.pdf`: the business reference for partners. Source for the public site texts and the commercial model.
- `Images/Blue-Hour-Tanker.png`: the original illustration (1672 × 941). Show it in full.
- Ignore: `Archive/` (older designs, a different case reference), `PDF/DGT-Claude-Instructions.pdf`
  (a print copy of `CLAUDE.md`), `START-HERE.html` and `Images/Twilight-Industrial-Tanker-Terminal.png`
  (alternate image, not used now).

## Can Claude open them?
Yes: all files are in this repo. The PDF and the big HTML go to the source readers ("Agents"),
so read them in parts: the PDF at most 20 pages per read, the HTML without its base64 image data.
If `Diesel-Global-Trading-2027/CLAUDE.md` or `CLAUDE-PROJECT-INSTRUCTIONS.txt` is missing or
unreadable, stop and tell me which one, so I can add it again. Any other missing file: go on and
say so in your final message.
On my PC (checked 3 December 2026): Node.js 24 and npm 11 are installed. PostgreSQL and Docker are
**not** installed. Choose one and say which in your final message:
- the app runs on real PostgreSQL, with Windows install steps for me (you may not install it yourself), and
  the tests run on a PostgreSQL-compatible local database such as PGlite, labelled as such; or
- another way that keeps PostgreSQL as the production database and lets me run the app with npm alone.
Label in the test results which tests ran on which database.

## Start from
- No app exists yet. Create it in `app/` at the top of the repo. Use Node.js, TypeScript and
  PostgreSQL, as `CLAUDE-PROJECT-INSTRUCTIONS.txt` says. Keep the platform (VPS 1) and JARVIS (VPS 2)
  separately deployable: JARVIS is not built now, but leave room for it (for example `app/platform/`).
- Keep the prototype `Diesel-Business-Blueprint.html` as it is. Do not change anything in
  `Diesel-Global-Trading-2027/`.
- Keep the fictional case `DGT-2027-027` with exactly the people, companies and values in
  `Diesel-Global-Trading-2027/CLAUDE.md`, "One case across all screens and records". Seed them.
  The case itself starts at **Offer under review**; its later steps belong to later milestones,
  but its ID, parties and case access must already be in the database.
- Do not use `Archive/`: it has an older case reference and would break consistency.
- Extra fictional test data you add (it is not in the sources, so label it "fictional test data"
  in the seed and in `TEST-RESULTS.md`):
  - a new applicant company and person that go through apply → reject → resubmit → approve → invite;
  - one revoked member: a second person at Delta Fuels whose membership Iris revokes
    (revoked applies to a person's membership; a revoked member can no longer sign in to company or case data);
  - one unrelated approved company and person with no access to `DGT-2027-027`.
  The five people in `Diesel-Global-Trading-2027/CLAUDE.md` stay exactly as written.
- Who gets in how: Iris (operator) is seeded with a test password. The five case people are seeded
  as already approved and invited. A new invitation is named (one person, one company, optional case
  access) and is accepted through its link on the local invitation preview page, where the person
  sets a test password.
- After sign-in a partner sees a private dashboard: their company, their membership state and, if they
  have case access, `DGT-2027-027` with its status, responsible person and next action, limited to what
  their role permits (Eva only the introduction and acknowledgement).
- The prototype's demo role switcher is not used in the app: each view comes from the signed-in account.

## Working means
- Every rule is enforced on the server, not only hidden in the screen: active membership,
  case access and action permission on every API request, export and document download.
- Tested with distinct accounts: buyer (Mara Vale, Delta Fuels), supplier (Leon Hart, North Quay),
  seller finance (Omar Reed, North Quay), broker (Eva Noor, Tide Agency), operator (Iris Chen, DGT),
  a revoked member and an unrelated company. Each sees only what its role permits; cross-company
  reads and writes, direct links and revoked access are refused.
- The full path works: apply → reject with reason → correct and resubmit → approve → invite → sign in.
  The reason and each state change are saved with actor, time, prior and new state.
- Data survives a restart (saved in the database, not only in the browser).
- Everything I can click is either backed by the database or labelled "Simulated".

## Design
- Like the prototype `Diesel-Business-Blueprint.html`: its visual hierarchy, wording and case.
  Deep teal, navy, ivory and restrained copper accents.
- Show `Images/Blue-Hour-Tanker.png` in full, at its natural aspect ratio (1672 × 941),
  never cropped, with text beside or below it.
- Make the current status, the responsible person and the next action prominent.
- Public site: a short business introduction, "Request access" (the application form) and partner sign-in.
  No cargo or company records on public pages.
- Accessible controls, visible keyboard focus. Check at 1440 × 900 and at 390 × 844 (phone).
- A local invitation preview page shows the invitation that would be emailed, instead of sending it.

## Light or dark
Light only, like the prototype.

## Not allowed yet
Off until I authorize them in the chat: live messaging (email, WhatsApp, Telegram), payments,
deployment, real market data. Invitations appear only in the local preview. Never use real
names, companies, bank details or passwords; seed passwords are test values in `.env.example`
or the seed file, never real ones. Never present a simulated price, signature, payment or
screening result as real.

## Where to work
As CLAUDE.md, "6 Repo", says. If this session starts in the main folder
instead of a worktree, make a worktree for it first; never work on main itself.
This file is the open job; follow it where CLAUDE.md's general notes are older than this job.

## Output
- The app in `app/`: source, database migrations, seed data, `.env.example` without secrets,
  startup commands and tests.
- `app/SETUP-WINDOWS.md`: exact PowerShell steps for my PC, from a fresh clone to the app open
  in my browser, plus how to run the tests and how to reset the demo data.
- When you show me the work, leave the app running on localhost (or give me the one command to start it)
  and list the test accounts.
- The milestone record in a new folder `milestones/m1-admission/`:
  `TEST-RESULTS.md` (each test, passed / failed / not run, which database, what is simulated).
Claude adds a short README.md in that folder that points back to this prompt file
at its final place, `milestones/m1-admission/instruction.md` (see "After my yes").

## After my yes
In one commit:
- Fill in "Result" and "What was decided" below, add a "Finished job" line at
  the top, and move this file into `milestones/m1-admission/`
  (CLAUDE.md, "5 Responsibility", "Living documents").
- Add this milestone's decisions and the open questions for me to `decision-log.md`.
- `app/`, `milestones/m1-admission/` (README.md, TEST-RESULTS.md, this file) and `decision-log.md` go to GitHub.
- Committed and pushed to main as CLAUDE.md, "6 Repo", says. If the push fails
  because main moved, `git fetch origin`, merge `origin/main` into the branch and
  push once more. On a merge conflict or a second failure, stop and tell me.

## Done when
- Every acceptance check of this milestone is written as a test and passes:
  the five steps in "Task", each item in "Working means", and step 1 of "MVP build order and
  acceptance checks" in `Diesel-Global-Trading-2027/CLAUDE.md`. Count the tests, passed and failed,
  and put the counts in your final message (and later under "Result").
  Tests for later milestones (RFQs, awards, settlement, JARVIS) do not count.
- You tested the finished work yourself before showing it to me: the setup from
  `app/SETUP-WINDOWS.md` works from a fresh clone, the tests pass, and in the built-in browser pane
  the full path works at 1440 × 900 and 390 × 844 with nothing breaking. You say what is backed by
  the database, what is simulated and what is untested, with browser checks separate from API and
  database tests.
- I gave my yes.

## Agents
You (the main session) start three kinds of helper. Each helper does only its
own part and stops there. Only you edit the shared parts of the app: the database schema and
migrations, the permission rules, the API code, the screens and the shared layout.

Order: first the source readers. Then you build the app and write the API contract
(the routes, the accounts and what each may do) in `app/docs/api-contract.md`. Then the test
writer, which may run while you finish the screens. Then you run everything. Then the checker.

If `Diesel-Global-Trading-2027/CLAUDE.md` or `CLAUDE-PROJECT-INSTRUCTIONS.txt` could not be read,
stop and tell me ("Can Claude open them?").

### 1. Source reader (2 helpers, one per file)
You read `Diesel-Global-Trading-2027/CLAUDE.md` and `CLAUDE-PROJECT-INSTRUCTIONS.txt` yourself
(they are short). The readers take the two big files: `Diesel-Business-Blueprint.html` and
`PDF/DGT-Blueprint.pdf`.
Start each one as the `source-reader` subagent (`.claude/agents/source-reader.md`).
Write each reader's prompt from `.claude/skills/write-prompt-file/prompts/source-reader-prompt.md`:
fill in its blanks for that file and this milestone, and keep its fixed instructions as they are.
If a reader reports a blocker, start it again once, alone. Still blocked: go on without that
file and say so in your final message.
- **Responsible for:** reading one source file and writing down what this milestone needs from it.
- **Stops at:** that one file. It writes no code and changes no files.
- **Returns:** the three headings of the template: Results (rules, statuses, screens and design,
  sample data, acceptance tests), Checks done, Blockers.
- **Must exist before it starts:** the source files; this file.
- **Can run alongside:** the other readers (each has its own file, and none changes files).

### 2. Test writer (one helper)
Start it as a general-purpose subagent. Write its prompt from
`.claude/skills/write-prompt-file/prompts/test-writer-prompt.md`: fill in its blanks, keep its fixed
instructions. After it returns, `git status --short` must show changes only in `app/tests/acceptance/`.
- **Responsible for:** writing the acceptance tests for "Working means" and "Done when" from the
  business rules and the API contract, not from the code: one test per check, with the distinct
  accounts listed in "Working means".
- **Stops at:** `app/tests/acceptance/`. It does not change app code, the schema or the contract.
  It does not commit. If the contract seems to break a business rule, it says so in its report.
- **Returns:** its test files, plus a short report: the tests written, which rule each one checks
  (with the section in `Diesel-Global-Trading-2027/CLAUDE.md`), and any rule it could not test.
- **Must exist before it starts:** `app/docs/api-contract.md`; the seed accounts.
- **Can run alongside:** your work on the screens. Not alongside a change to the contract or the schema.

### 3. Checker (one helper)
Start it as a general-purpose subagent. Write its prompt from
`.claude/skills/write-prompt-file/prompts/checker-prompt.md`: fill in its blanks, keep its fixed
instructions. After it returns, `git status --short` must be the same as before.
- **Responsible for:** the check in "Done when" (all of it except my yes): fresh-clone setup from
  `app/SETUP-WINDOWS.md` in a temporary folder, the test run, and the full path in the built-in
  browser pane at both sizes, signed in as each test account. It did not build the app. Its check is
  the check "Done when" asks of you: you read its report and pass its results on to me.
- **Stops at:** its report. It fixes nothing and commits nothing. It stops any app it started,
  deletes its temporary folder, and puts the browser pane back to its normal size when done.
- **Returns:** yes or no for each "Done when" check; the tests passed, failed and not run;
  each problem with the screen, account or test where it appears; what is simulated.
  The counts in your final message and under "Result" are the checker's counts.
- **Must exist before it starts:** the app, `app/SETUP-WINDOWS.md` and the tests.
- **Can run alongside:** nothing that changes the app. You fix what it found and run the checker
  once more before showing me. If that second check still finds problems, show me the work anyway and list them.

## Claude decides
- The web framework, database library, test framework and how files are split inside `app/`.
- The PostgreSQL choice in "Can Claude open them?".
- How sign-in works locally (for example password or magic link shown in the local preview).
- The exact wording of screens not in the prototype.
Claude lists what it chose in its final message.

## Result

## What was decided
