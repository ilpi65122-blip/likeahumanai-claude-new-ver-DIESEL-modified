# Instruction: <which milestone is being built, in a few words>

<!-- Template for a prompt file. Copy it into the project folder as instruction.md
     and fill in every <hint>. Delete a line only if it truly does not apply.
     Made from the course template (likeahumanai-claude-new-ver), changed for the
     Diesel project (December 2026). First used for milestone 1 (instruction.md). -->

Read this file first. You are a new Claude session. You have not seen the chat
that wrote this file. Follow CLAUDE.md for who does what, and
`Diesel-Global-Trading-2027/CLAUDE.md` for the business rules.

## Task
<One or two sentences: which milestone to build, for whom, and what must work at the end (the user story, step by step).>
Work on your own without stopping to ask.
Anything not decided here: you decide, and note it in your final message.

## Sources
<Every file Claude must read, one per line, with a short name. Say which ones are the source for rules, for design and for sample data, and which ones to ignore.>

## Can Claude open them?
<Whether the files are in the repo, how to read the big ones (PDF in parts, HTML without image data), and what is installed on my PC to run the app (Node.js, PostgreSQL). Say what to do if something is missing.>

## Start from
<What exists now: the app in `app/` after the last milestone, or nothing. Name the prototype and earlier milestone folders.>
<What must be kept working (earlier milestones, the case `DGT-2027-027`).>
<Anything Claude must NOT use, and why (for example the Archive folder).>

## <Word from the task, e.g. "Working"> means
<Three to six short rules that make the word concrete. Each rule should be something Claude can test on the finished app (for example: enforced on the server, tested with distinct accounts).>

## Design
<What should stay like the prototype (layout, palette, image, status / owner / next action).>
<What should change or be added. Screen sizes to check.>

## Light or dark
<One of: light only / dark only / follow the computer's setting.>

## Not allowed yet
<What stays off until I authorize it in the chat (usually: live messaging, payments, deployment, real market data). How it may appear instead (a labelled simulation, a local preview).>

## Where to work
<Usually just: "As CLAUDE.md, 6 Repo, says." Name another worktree or branch only if this job must go there. Never straight on main.>

## Output
<Where the code goes (usually `app/`) and how I start it on Windows (setup file and commands).>
<What else is delivered: migrations, seed data, `.env.example`, tests, test results file.>
<Folder for the milestone record, for example `milestones/m2-rfq/`.>
Claude adds a short README.md in that folder that points back to this prompt file.

## After my yes
<Which files go to GitHub (the app, the milestone folder, this prompt file, `decision-log.md`).>
<How it is committed and reaches main: usually just "As CLAUDE.md, 6 Repo, says." Write more only if this job is different.>

## Done when
- <Something countable that proves nothing is missing (for example: every acceptance test of this milestone from the sources is written and passes). Say what counts and what does not (later milestones, simulated parts).>
- You tested the finished work yourself before showing it to me, and said what is real, simulated or untested.
- I gave my yes.

## Agents
<The helpers the session starts, or "None: the session does all the work itself." Example: milestones/m1-admission/instruction.md, "Agents".>
<For each helper: which prompt template in `.claude/skills/write-prompt-file/prompts/` it uses (source reader, test writer, checker) and which worker; what it is responsible for; where it stops (which files it may change, and that it does not publish or commit); what it returns; what must exist before it starts; what it can run alongside.>
<The order of the helpers. Which shared parts only the main session edits (for example the database schema, the permission rules, the shared layout). Two helpers never edit the same code; needing another helper's result only sets the order.>
<What happens when a helper fails (for example a file cannot be read, or setup fails), and how many check rounds there are before the work is shown to me.>
<If a helper does the check from "Done when", say that its check counts as yours, which count goes into "Result", and that it cannot judge my yes.>

## Claude decides
<Choices you are happy to leave to Claude (for example: libraries, folder layout inside `app/`, test framework). Claude lists what it chose in its final message.>

<!-- Leave the two headings below empty. Claude fills them in after my yes,
     so a fresh session can see from this file alone that the work is done. -->

## Result
<Claude fills this in after my yes: "Done", how to start the app, the folders with the files, and the countable proof from "Done when" (tests passed, unrun, simulated).>

## What was decided
<Claude fills this in after my yes: each choice from "Claude decides" and any choice made during the work, one line each, with the answer.>
