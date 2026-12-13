# Run Diesel Global Trading 2027 on Windows

Milestone 1: company applications, operator approval or rejection, resubmission, named partner invitations,
sign-in and role-based access for case `DGT-2027-027`.
Milestone 2: private requests for quotation (RFQs), supplier invitations, private offers with unchanged revisions,
correction requests and the selection of one revision.
Milestone 3: the cargo dossier: contract v1 drafted from the selected revision, buyer and seller signatures on the same
version (simulated, not legally binding), discharge evidence, delivery confirmation, the cargo invoice, bank receipt
matching (no money moves), exceptions for a wrong quantity or a short payment, and closure by the operator.
Milestone 4: **JARVIS**, a second program next to the app. It reads simulated emails, checks their attachments, prepares
drafts that a person must approve, delivers approved notifications through a simulated mail provider with safe retries,
and sends unclear emails to the operator for manual review. Plus backup and an isolated restore.
Everything is fictional. Nothing is deployed, sent or paid, and no real email is received or sent.

## Desktop button: start everything with one double-click

Once, after `git pull`: open the folder `app\launcher` in File Explorer and double-click **Create desktop button.cmd**.
A **DGT 2027** icon appears on your desktop. Double-clicking it:

1. checks Node.js (and opens nodejs.org if it is missing or too old) and runs `npm install` when packages are missing or changed;
2. creates `app\.env` from `.env.example` only if you have none (your own `.env` is never changed);
3. starts the app in a window called **DGT app**, waits until it answers, then starts JARVIS in a window called **DGT JARVIS**
   (in the mail mode your `.env` sets);
4. opens the app in your browser.

**Ports:** the button always uses DGT's own ports, **4270** for the app (http://localhost:4270) and **4271** for the
JARVIS page, so it stays clear of your other local projects (3000 and 3027 are taken on your PC). If another program
ever has one of them, the button stops and says which line to add to `app\.env` (`DGT_LAUNCHER_PORT=...` or
`DGT_LAUNCHER_JARVIS_PORT=...`). `PORT` in `.env` is only for the manual `npm start`; to make `npm start` and
`npm run backup` use 4270 too, set `PORT=4270`, `PLATFORM_URL=http://127.0.0.1:4270` and `JARVIS_PORT=4271` in `app\.env`.

If the app is already running, it only opens the browser. To stop, close the two windows (or press Ctrl+C in them).
If you move the repo folder, double-click **Create desktop button.cmd** again.

## Connect JARVIS to the real Gmail mailbox (optional, about 10 minutes)

Get the code first (`git fetch origin; git checkout main; git pull`, then `cd app; npm install`), then follow
section 5f. Until you do, JARVIS keeps using the simulated mailbox and nothing real is read or sent.

## Already ran milestone 4? Get milestone 5, the first pilot cargo (3 commands)

Stop the app (Ctrl+C) if it is running, then in PowerShell, in the repo folder:

```powershell
git fetch origin; git checkout pilot-broker; git pull
cd app; npm install; npm start
```

No reset is needed: on start the app adds the pilot case `DGT-2027-P01` (Ronifica, Santos, Mr WHO) with DGT's brokerage
mandate to your existing data. Walk through it in section 5e. (Once the milestone is approved it is on `main` and the
first line becomes `git checkout main; git pull`.)

## Already ran milestone 3? Get milestone 4 (two windows)

Stop the app (Ctrl+C) if it is running, then in PowerShell, in the repo folder:

```powershell
git fetch origin; git checkout main; git pull
cd app; npm install; npm run db:reset; npm start
```

Then open a **second** PowerShell window in the same `app` folder and start JARVIS:

```powershell
npm run jarvis
```

The app is at http://localhost:3000 and the simulated mailbox at http://localhost:3100. The app works without JARVIS:
if you stop JARVIS (Ctrl+C), cases keep working and new emails and drafts wait until it is back (section 5d).

## Already ran milestone 2? Get milestone 3 (3 commands)

Stop the app (Ctrl+C) if it is running, then in PowerShell, in the repo folder:

```powershell
git fetch origin; git checkout main; git pull
cd app; npm install; npm run db:reset; npm start
```

`npm run db:reset` starts the demo again at "Offer under review", so you can walk all nine steps (section 5c).
Without it, your existing data is kept: the new tables are added, and a case you already awarded gets its draft contract.

## Already ran milestone 1? Get milestone 2 (3 commands)

Stop the app (Ctrl+C) if it is running, then in PowerShell, in the repo folder:

```powershell
git fetch origin; git checkout main; git pull
cd app; npm install; npm start
```

On its first start the app adds the milestone 2 sample records (the RFQ and two offers on `DGT-2027-027`) to your
existing demo data. For a clean start instead, run `npm run db:reset` before `npm start`.

## What you need

- **Node.js 22.9 or newer** (you have Node.js 24 and npm 11). Check in PowerShell: `node -v`
- **Git**: `git --version`
- **PostgreSQL is optional.** By default the app uses **PGlite**, which is PostgreSQL compiled to WebAssembly.
  It is installed by `npm install` and saves its data in the folder `app\.pglite`. The same SQL runs on a real
  PostgreSQL server; see "Use a real PostgreSQL server" below.

## 1. Get the code (once)

```powershell
cd $HOME\Documents
git clone https://github.com/ilpi65122-blip/likeahumanai-claude-new-ver-DIESEL-modified.git
cd likeahumanai-claude-new-ver-DIESEL-modified
git checkout main
```

If you already have the folder: `cd` into it, then `git fetch origin`, `git checkout main` and `git pull`.
To try a milestone before your yes, check out its branch instead (milestone 2: `m2-rfq`).

## 2. Install and configure (once)

```powershell
cd app
npm install
Copy-Item .env.example .env
```

`.env` holds only local settings. It is never committed.

## 3. Start the app

```powershell
npm start
```

The first start creates the database and the fictional sample data, then prints the test accounts.
Open **http://localhost:3000** in Edge or Chrome. Stop the app with **Ctrl+C**.

If port 3000 is busy: `$env:PORT=3005; npm start` and open http://localhost:3005 (not 3100: JARVIS uses that).

## 4. Test accounts

Every account uses the test password **`Test-Only-2027!`** (from `.env`, `SEED_PASSWORD`). Never use a real password.

| Person | Email | What they see |
|---|---|---|
| Iris Chen (operator, DGT) | iris.chen@dgt.example | Applications, Partner CRM, Invitations, Audit history, the case |
| Mara Vale (buyer, Delta Fuels) | mara.vale@deltafuels.example | Delta Fuels and case DGT-2027-027 |
| Leon Hart (supplier, North Quay) | leon.hart@northquay.example | North Quay and the case |
| Omar Reed (seller finance, North Quay) | omar.reed@northquay.example | North Quay (no profile editing) and the case |
| Eva Noor (broker, Tide Agency) | eva.noor@tideagency.example | Only the introduction and its acknowledgements |
| Tom Ash (revoked, Delta Fuels) — *fictional test data* | tom.ash@deltafuels.example | A "revoked" membership and no company or case records |
| Sofia Park (unrelated, Granite Bay Petroleum) — *fictional test data* | sofia.park@granitebay.example | Her own company only, no case |
| Ines Duarte (rival supplier, Saltmarsh Energy) — *fictional test data* | ines.duarte@saltmarsh.example | The RFQ and only her own offer, never North Quay's |

## 5. Try the whole path (about 5 minutes)

1. Open http://localhost:3000, choose **Request access** and submit an application for a made-up company.
   Click **Open my application status** and keep that tab: it is the applicant's private link.
2. In a second browser window (or a private window), **Partner sign-in** as Iris. Open **Applications**,
   open the new application and **Reject with reason** (for example "Registration number is missing a country prefix.").
3. Back in the applicant tab, reload: the state is **Rejected** with Iris's reason. Correct the form, tick the "fictional test data only" box again (it is asked on every submission) and **Resubmit**. It is **Pending** again, version 2.
4. As Iris, open the application again and **Approve company**. Click **Invite <name>**. Case access is optional: to give it, choose case `DGT-2027-027`
   **and** its case role (both are needed together). Then **Create invitation**.
5. Open **Message preview** (top menu). It shows the invitation email that would be sent (it is **not** sent).
   Click its link in a private window, set a password of 12+ characters and accept: the new partner is signed in.
6. Sign in as each test account above and compare what each one sees. Try a direct link you should not have, for example
   as Eva: http://localhost:3000/cases/DGT-2027-027/documents/doc_rfq — it answers **No access**.
7. As Iris, open **Partner CRM** and **Revoke** a membership with a reason. That person loses access on their next click.

## 5b. Try milestone 2: request, offers, correction and selection (about 5 minutes)

1. Sign in as **Mara**. Open case **DGT-2027-027**. Below the case desk you see the request for quotation and
   **Compare offers**: North Quay v1 ($710/t, *specification sheet missing*) next to Saltmarsh Energy v1 ($724/t).
2. Under North Quay, keep the suggested reason and click **Request missing specification**.
   The case status becomes **Correction requested** and Leon is responsible. v1 is kept.
3. In a private window, sign in as **Leon**. He sees only North Quay's offer and the buyer's reason.
   In **Submit revised offer (v2)** keep the price and dates, choose the file
   `app\samples\DGT-2027-027-specification-sheet-FICTIONAL.pdf` and click **Submit revised offer**.
4. Back as **Mara**, reload: **Revised offer under review**. v1 shows "Returned for correction"; v2 can be selected.
   Click **Select this revision (North Quay v2)**. The status is **Offer selected** and the award is locked to v2
   (25,000 t × $710 = $17,750,000).
5. Sign in as **Ines**: she sees only her own offer, now **Not selected**, and nothing about North Quay.
   **Message preview** shows the messages that would be sent (not sent).
6. To start a new request: as Mara, **Trade desk → New request for quotation**. It opens case DGT-2027-028;
   invite a company's person from the case page.

To repeat the demo, reset the data (section 7).

## 5c. Try milestone 3: contract, delivery, invoice, payment and closure (about 10 minutes)

Start from a fresh demo (`npm run db:reset`, then `npm start`) and do steps 1 to 4 of section 5b (correction, v2, select v2).
Open case **DGT-2027-027** each time; the **Cargo dossier** below the case history shows the nine steps.

| Step | Sign in as | What to do | New status |
|---|---|---|---|
| 4 | Mara | Next action **Record buyer signature**: type `Mara Vale`, tick the box, click **Record buyer signature** | Buyer signature recorded |
| 5 | Leon | Type `Leon Hart`, tick the box, **Record seller signature** (same contract v1) | Contract signed |
| 5½ | Leon | **Record discharge**: keep 25000 t and 12 March 2027, choose `app\samples\DGT-2027-027-discharge-record-FICTIONAL.pdf` | (no change; Mara is now responsible) |
| 6 | Mara | **Confirm 25,000 t received** | Delivery confirmed |
| 7 | Omar | **Issue cargo invoice** (dates are proposed): 25,000 t × USD 710 = USD 17,750,000 | Invoice issued |
| 8 | Omar | **Confirm matched payment**: bank reference `NQ-BANK-2027-0409-001`, value date 2027-04-09, amount 17750000, file `app\samples\DGT-2027-027-bank-statement-full-FICTIONAL.pdf` | Payment confirmed (balance USD 0) |
| 9 | Iris | All six closure checks are ticked: **Close cargo case** | Closed |

Try the exceptions too (reset first):
- **Short payment:** at step 8 enter `NQ-BANK-2027-0409-002` and amount 10000000 (file `...-bank-statement-part-FICTIONAL.pdf`).
  The balance shows USD 7,750,000, a payment shortfall exception is open with Iris, and Iris cannot close.
  Enter the same bank reference again: it is refused and the balance does not change. Then record `NQ-BANK-2027-0416-003`
  for 7750000 (file `...-bank-statement-rest-FICTIONAL.pdf`): the balance is 0 and Iris can close.
- **Wrong quantity:** at step 5½ enter 24500 t. Mara cannot confirm; she clicks **Report a discrepancy**. Iris is
  responsible, resolves it with the agreed quantity, and Mara then confirms 24,500 t (invoice USD 17,395,000).
- **Privacy:** Ines (the rival supplier) sees only "Not selected", never the contract, delivery, invoice or payment.

Signatures are simulated and not legally binding; receipts are evidence only (no money moves through DGT).

## 5d. Try milestone 4: JARVIS (about 10 minutes)

Start from a fresh demo: `npm run db:reset`, `npm start`, and `npm run jarvis` in a second window.

| Step | Where / sign in as | What to do | What you should see |
|---|---|---|---|
| 1 | Mara → **JARVIS** | Read the **Attachment check** and the drafted message to Leon | "JARVIS flagged the absent specification sheet on v1." The draft waits for Mara. |
| 2 | Mara → case page | **Request missing specification** as before (milestone 2) | The JARVIS correction draft closes as "No longer needed": Leon gets one message, not two. |
| 3 | http://localhost:3100 | **(a) Leon Hart sends the specification sheet** | Within seconds: matched to DGT-2027-027 (see the JARVIS log). |
| 4 | Leon → **JARVIS** | Read **Evidence received by email** (price, quantity, window all match v1), click **Submit the next revision with this attachment** | The case page opens with the emailed PDF already chosen; Leon clicks **Submit revised offer**. |
| 5 | Mara → **JARVIS** | **Revision comparison ready**: "Price and window match v1." Click **Mark as read**, then select v2 on the case page | Offer selected (milestone 3 continues as before). |
| 6 | Iris → **JARVIS** | Each later step gives a **Case handoff ready** draft to Iris. Edit if you like, then **Approve and queue the message** | One message in **Message preview** and one file in the mailbox page's **Sent folder**. |
| 7 | http://localhost:3100 | Drop samples **(b)**, **(c)** and **(d)** | Iris → JARVIS → **Manual review**: unknown sender, no case ID, not a PDF. Link one to the case and sender, or dismiss it with a reason. |
| 8 | http://localhost:3100 | Set the failure switch to **Refuse every message**, then Iris approves a handoff draft | After 5 tries it shows under **Delivery failures and retries**. Set the switch back to **Normal**, click **Retry delivery**: delivered once. |
| 9 | Second window | Stop JARVIS (Ctrl+C) | After a minute the JARVIS screen says "JARVIS is offline. Cases continue". Start it again: waiting work is done once, never twice. |

Rival privacy: Ines (Saltmarsh) sees no JARVIS item about North Quay; Eva, Tom and Sofia see none.

**Backup and restore in isolation** (with the app running, in a third window in `app`):

```powershell
npm run backup                              # if the app runs on another port, set the same $env:PORT first
npm run restore -- "backups\backup-DATE"   # the folder name that npm run backup printed
```

The restore checks every file's SHA-256 checksum, loads a **separate copy** (folder `app\restored\...`) and starts it at
http://localhost:3200, where DGT-2027-027 opens on its selected revision. Your working data at port 3000 is not touched.
Stop the copy with Ctrl+C. The copy shows JARVIS as offline: no JARVIS is connected to it.

If a file in the JARVIS inbox is not a usable email (for example a sample file copied by hand with a broken attachment),
JARVIS moves it to `app\.jarvis\mailbox\rejected` with the reason and carries on; the mailbox page lists it under
"Set aside". `npm run db:reset` does not empty the mailbox folders; delete `app\.jarvis\mailbox` to start them fresh.

## 5e. Try milestone 5: the first pilot cargo with DGT as broker (about 10 minutes)

All terms are working assumptions and the people are placeholder accounts (test password as above).

1. Sign in as **signatory@santos.example**. Open case **DGT-2027-P01**, then **Open the brokerage record**: Santos pays
   USD 2.00/t on the accepted quantity, DGT 25 %, Ronifica 75 %, earned when the cargo payment is confirmed, due 15 days later.
   Type `Santos Signatory`, tick the box and **Record fee agreement signature**.
2. Sign in as **who@mrwho.example** (buyer). Open the case, review Santos's v1 and select it, then sign the contract as `Mr WHO`.
   The buyer sees no commission figures, only that a seller-paid mandate exists.
3. As Santos Signatory, try to countersign the contract: it is refused until DGT and Ronifica have signed the fee agreement.
4. Sign in as **desk@ronifica.example**: the brokerage record shows Ronifica's own share only. Sign it as `Ronifica Desk`.
   Then as **iris.chen@dgt.example**, sign it as `Iris Chen`. Now Santos Signatory can countersign.
5. Finish the cargo as in 5c with the pilot people: Santos Signatory records discharge (Buenos Aires, 20–30 April 2027,
   25,000 t), Mr WHO confirms delivery, **finance@santos.example** issues the invoice (USD 18,625,000) and records the receipt.
6. Open the brokerage record as Iris: DGT's fee invoice USD 12,500 and Ronifica's statement USD 37,500, due 15 days after
   the receipt's value date. Iris confirms DGT's fee received; Ronifica confirms its own. The mandate shows "Commission paid".

## 5f. Connect JARVIS to the real Gmail mailbox (optional, about 10 minutes)

JARVIS can read and send real email through one Gmail account (`ilpi65122@gmail.com`). It is **off until you switch it
on in `app\.env`**, and you can switch it back off at any time. What stays the same: a person approves every outgoing
message on the platform, unknown senders go to manual review, and JARVIS never deletes or moves your mail.

**What JARVIS reads.** Only inbox messages with "DGT" in the subject, received from the day you first switch it on,
that it has not handled yet. It adds the Gmail label `JARVIS-processed` to each one so it never reads it twice
(`JARVIS-set-aside` too if it could not use it). It does not change read/unread, delete or move anything.
Change what it reads with `JARVIS_GMAIL_FILTER` (Gmail search words) and `JARVIS_GMAIL_SINCE` (a date).

**What JARVIS sends** (`JARVIS_GMAIL_SEND`):

| Setting | What happens to a message a person approved |
|---|---|
| `off` (start here) | Nothing leaves Gmail. It goes to the simulated sent folder, as before. |
| `test` | It is sent only to `JARVIS_GMAIL_TEST_TO` (default: the JARVIS mailbox itself), with the real recipient in the subject. Nobody else gets anything. |
| `live` | It is sent to the real recipient, but **only** if that address (or its @domain) is on `JARVIS_SEND_ALLOWLIST`. Anyone else is blocked and shown under Delivery failures. |

The fictional test accounts (Mara, Leon...) have `.example` addresses, so `live` blocks them unless you list them.

### Step 1: make a Google app password (once)

JARVIS signs in with an **app password**, a separate 16-letter password only for JARVIS. Your normal Gmail password is
never used or stored, and you can delete the app password in one click.

1. Sign in to Gmail as `ilpi65122@gmail.com` in your browser.
2. Turn on 2-Step Verification if it is off: https://myaccount.google.com/signinoptions/twosv
   (Google only offers app passwords when 2-Step Verification is on.)
3. Open https://myaccount.google.com/apppasswords, type the name `DGT JARVIS`, press **Create**.
4. Google shows 16 letters in four groups, like `abcd efgh ijkl mnop`. Copy them now; Google shows them only once.

If the app passwords page says the setting is not available, your account uses Advanced Protection or is a work
account whose administrator turned app passwords off. Tell Claude; JARVIS then needs a Google OAuth sign-in instead.
Changing your Google password later cancels every app password: make a new one and put it in `.env` again.
(Google: https://support.google.com/mail/answer/185833)

IMAP is always on for personal Gmail accounts since January 2025, so there is nothing to switch on in Gmail's settings
(Google: https://support.google.com/mail/answer/7126229).

### Step 2: put the settings in `app\.env` (on your PC only)

Open `app\.env` in Notepad (`notepad .env` from the `app` folder) and add these lines at the end. Paste your own
app password; spaces are fine.

```
JARVIS_MAIL_MODE=gmail
JARVIS_GMAIL_ADDRESS=ilpi65122@gmail.com
JARVIS_GMAIL_APP_PASSWORD=abcd efgh ijkl mnop
JARVIS_GMAIL_SEND=off
```

`.env` is never committed to GitHub (it is in `.gitignore`). Do not paste the app password into a chat, an issue or
any other file. If it ever leaks, delete it at https://myaccount.google.com/apppasswords and make a new one.

### Step 3: check the connection (sends nothing)

```powershell
cd app
npm run jarvis:check-gmail
```

You should see `IMAP login OK`, the number of messages JARVIS would read, and `SMTP login OK (no message sent)`.
If Google refuses the login, check the address and that you pasted the app password, not your normal password.

### Step 4: run JARVIS with Gmail

Two windows, as in section 5d: `npm start` in the first, `npm run jarvis` in the second. The second window now says
`REAL Gmail ilpi65122@gmail.com`, and http://localhost:3100 shows what JARVIS reads, what it handed to the platform and
what it sent. The JARVIS pages on http://localhost:3000/jarvis show a **Live email** note instead of "Simulated".

### Step 5: try it

1. **Receive.** From another email account, send an email to `ilpi65122@gmail.com` with the subject
   `DGT-2027-027 specification sheet` and a PDF attached. Within a minute it appears on the platform. Your sending
   address is not one of the fictional accounts, so it lands under **Manual review** for Iris with the reason
   "unknown sender". That is the safety rule working. (To have it matched to the case, the sender must be a named
   account on the platform with access to the case.)
2. **Send, as a test.** Set `JARVIS_GMAIL_SEND=test` in `.env` and restart JARVIS (Ctrl+C, `npm run jarvis`). Sign in as
   Mara, approve a JARVIS draft on http://localhost:3000/jarvis/drafts. Within seconds the message arrives in the
   `ilpi65122@gmail.com` inbox with the subject `[DGT test, meant for ...]`. Nobody else receives it.
3. **Live** (only when you are ready to email real partners): set `JARVIS_GMAIL_SEND=live` and
   `JARVIS_SEND_ALLOWLIST=` with the exact addresses or `@domains` JARVIS may write to, comma-separated.

To switch Gmail off again: set `JARVIS_MAIL_MODE=simulated` (or delete the line) and restart JARVIS.

## 6. Run the tests

```powershell
npm test
```

The tests start their own in-memory database (PGlite) for each test file, so they do not touch your demo data
and do not need the app to be running. `npm run typecheck` checks the TypeScript.

## 7. Reset the demo data

Stop the app (Ctrl+C), then:

```powershell
npm run db:reset
npm start
```

This deletes every table in the configured database and loads the fictional sample data again.
(Deleting the folder `app\.pglite` while the app is stopped does the same for PGlite.)

## Use a real PostgreSQL server (optional)

Install PostgreSQL 16 or 17 for Windows from https://www.postgresql.org/download/windows/ (the EDB installer).
Remember the password you give the `postgres` user. Then in PowerShell (adjust the version folder if needed):

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -c "CREATE USER dgt WITH PASSWORD 'choose-a-local-password' CREATEDB;"
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -c "CREATE DATABASE dgt OWNER dgt;"
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -c "CREATE DATABASE dgt_test OWNER dgt;"
```

Set this line in `app\.env`:

```
DATABASE_URL=postgres://dgt:choose-a-local-password@localhost:5432/dgt
```

Then `npm run db:reset` and `npm start`. The start message says which database is in use.
To run the tests against PostgreSQL instead of PGlite (this drops and rebuilds the test database's tables):

```powershell
$env:TEST_DATABASE_URL="postgres://dgt:choose-a-local-password@localhost:5432/dgt_test"; npm test; Remove-Item Env:TEST_DATABASE_URL
```

## What is switched off

- **WhatsApp, Telegram:** off. Platform messages are saved and shown only at http://localhost:3000/dev/outbox, on this computer.
- **Email:** JARVIS uses the local simulated mailbox (`app\.jarvis\mailbox`, shown at http://localhost:3100) unless you
  switch on the real Gmail mailbox in `.env` (section 5f). Even then it sends nothing unless `JARVIS_GMAIL_SEND` is
  `test` or `live`, and only what a person approved.
- **Payments and real market data:** not built. The app refuses to start if `LIVE_MESSAGING` or `PAYMENTS` is set to `true`.
- **Deployment:** none. The app listens on `127.0.0.1` only.

## Troubleshooting

- `npm` is blocked by script policy: run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once, or use `npm.cmd`.
- "Port already in use": another copy is running. Close it, or use `$env:PORT=3005` (JARVIS then needs `$env:PORT=3005` too, so it finds the app).
- JARVIS says "Gmail mailbox problem" or "Invalid credentials": run `npm run jarvis:check-gmail` and see section 5f, step 3.
  JARVIS keeps handling cases meanwhile and tries Gmail again every minute.
- JARVIS says "Platform not reachable" or "No service token yet": start the app first (`npm start`); it writes the token
  file `app\.jarvis\service-token` that JARVIS reads. Never copy this file into Git.
- Forgot which window is the applicant: use **Message preview**; the "application received" message holds the status link.
