# Run Diesel Global Trading 2027 on Windows

Milestone 1: company applications, operator approval or rejection, resubmission, named partner invitations,
sign-in and role-based access for case `DGT-2027-027`.
Milestone 2: private requests for quotation (RFQs), supplier invitations, private offers with unchanged revisions,
correction requests and the selection of one revision. Everything is fictional. Nothing is deployed, sent or paid.

## Already ran milestone 1? Get milestone 2 (3 commands)

Stop the app (Ctrl+C) if it is running, then in PowerShell, in the repo folder:

```powershell
git fetch origin; git checkout m2-rfq; git pull
cd app; npm install; npm start
```

On its first start the app adds the milestone 2 sample records (the RFQ and two offers on `DGT-2027-027`) to your
existing demo data. For a clean start instead, run `npm run db:reset` before `npm start`.
(After your yes, milestone 2 is on `main`: use `git checkout main` and `git pull`.)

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

If port 3000 is busy: `$env:PORT=3100; npm start` and open http://localhost:3100.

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

- **Email, WhatsApp, Telegram:** off. Messages are saved and shown only at http://localhost:3000/dev/outbox, on this computer.
- **Payments and real market data:** not built. The app refuses to start if `LIVE_MESSAGING` or `PAYMENTS` is set to `true`.
- **Deployment:** none. The app listens on `127.0.0.1` only.

## Troubleshooting

- `npm` is blocked by script policy: run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once, or use `npm.cmd`.
- "Port already in use": another copy is running. Close it, or use `$env:PORT=3100`.
- Forgot which window is the applicant: use **Message preview**; the "application received" message holds the status link.
