> **History, copied unchanged from the course repo** (https://github.com/ilpi65122-blip/likeahumanai-claude-new-ver).
> It shows how the harness was first made, for the course page job. The Diesel pipeline is in `CLAUDE.md`.

# 1 Systems

| Tool | Role |
|---|---|
| Claude Code | I do the work here |
| GitHub | Only stores the record of the work |

# 2 Current pipeline

Work: the beginner-friendly web page for my course exercises.

1. I took an AI course and got a playground with exercises, plus slides.
2. I sent Claude a prompt: read that one page in Chrome and make an easier beginner version as an artifact.
3. Claude read the page and made the first artifact. **WAIT**: I waited for Claude to finish.
4. I looked at the artifact and it was not right: the design needed to change.
5. **LOOP**: I asked Claude to modify the design, so the work went back to the making step. **WAIT**: I waited for Claude to finish again.
6. I looked again and the design was good.
7. I stopped there.

# 3 Handoff artifacts

History: this table shows the old pipeline. The current artifact table is in `CLAUDE.md`, "3 Handoff artifacts".

| Stage | What is passed on | Where it lives |
|---|---|---|
| 1. Took the course, got the playground and slides | The link to the playground page (used by me and by Claude) | Open Chrome tab and the chat |
| 1. Took the course, got the playground and slides | My own idea of what "easier" should mean | **Only in my head** |
| 2. Sent Claude the prompt | The prompt text (used by Claude) | **Only in the chat** |
| 3. Claude read the page and made the first artifact | The artifact (used by me) | Opened in Chrome |
| 3. Claude read the page and made the first artifact | Claude's message (used by me) | **Only in the chat** |
| 4. Looked at the artifact, design not right | My idea of what to change in the design (used by Claude) | **Only in my head**, then sent in the chat |
| 5. Asked Claude to modify the design (loop) | The changed artifact (used by me) | Opened in Chrome, same place as before |
| 6. Looked again, design was good | My decision that it is good | **Only in my head** |
| 7. Stopped | The finished page | The artifact in Chrome, saved nowhere else |

# 4 Simplify

What causes delay: waiting for Claude, and asking for the design change after the first artifact.

Decisions:

1. Yes: put my design wishes into the first prompt, so there is no second round.
2. Yes: do something else while Claude works, and come back when it is finished.
3. Yes: save my prompt in a file in this folder, so I do not explain the same things again.
4. Yes: end by saving the finished page to GitHub, so the page is stored and my approval is recorded.

New pipeline:

1. Take the course and get the playground page. Produces: **the link to the playground page**.
2. Write the prompt in a file in this folder. It says what "easier" means, how the design should look, and which link to read. Produces: **the prompt file**.
3. Give Claude the prompt file and do something else while it works. Produces: **the artifact**, with the design already right.
4. Look at the artifact once to check it. Produces: **my yes or no**.
5. Save the finished page to GitHub. Produces: **the stored page**, which also records that I approved it.

What I still need to keep for a good result:

- A short written description of the design I like.
- A complete first prompt, so Claude does not have to stop and ask.
- The prompt file, updated when I change my mind.
- One check of the artifact before saving.

# 5 Responsibility

History: this table was written when the pipeline was planned. Who updates each artifact now is in `CLAUDE.md`, "3 Handoff artifacts".

| Artifact | Where it lives | Who has the final say |
|---|---|---|
| The link to the playground page | Open Chrome tab, and written in the prompt file | Me |
| The prompt file | A file in this folder | Claude |
| The artifact (the web page) | Opened in Chrome | Claude makes it on its own |
| My yes or no on the finished page | The chat with Claude | Claude checks first, then I give the final yes or no |
| The stored page | GitHub | Claude, right after my yes on the page |

In short: I choose the link and I give the final yes at the end. Everything in between, Claude does without stopping to ask.

# 6 Repo

How I work today:

- I work alone.
- I run more than one Claude session at the same time.
- Everything is on one branch, `main`, in one folder, with one copy on GitHub.

What I decided:

| Question | Decision |
|---|---|
| How to keep each piece of work separate | Worktree: each session gets its own folder and its own branch, created by the Claude desktop app |
| How changes are checked before they are merged | I try the site in the browser first; a change goes into `main` only after my yes |
| How sessions at the same time stay out of each other's way | One task and its own files per session; I never give two sessions the same file |
