-- Milestone 5 (pilot): DGT as broker. A brokerage mandate is a record separate from the cargo invoice and from
-- membership fees (Diesel-Global-Trading-2027/CLAUDE.md, "Business model": payer, rate, calculation basis, earning event).
-- Rules: milestones/m5-pilot-broker/instruction.md and milestones/m5-pilot-broker/proposal.md (working assumptions).

CREATE TABLE brokerage_mandates (
  id                     text PRIMARY KEY,
  case_id                text NOT NULL UNIQUE REFERENCES cases(id),
  payer_organization_id  text NOT NULL REFERENCES organizations(id),
  broker_organization_id text NOT NULL REFERENCES organizations(id),
  rate                   numeric(12,2) NOT NULL CHECK (rate > 0),
  currency               text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  rate_unit              text NOT NULL DEFAULT 't',
  basis                  text NOT NULL DEFAULT 'accepted_quantity' CHECK (basis IN ('accepted_quantity')),
  earning_event          text NOT NULL DEFAULT 'payment_confirmed' CHECK (earning_event IN ('payment_confirmed')),
  due_days               integer NOT NULL CHECK (due_days BETWEEN 0 AND 180),
  status                 text NOT NULL DEFAULT 'awaiting_signatures'
                           CHECK (status IN ('awaiting_signatures', 'active', 'earned', 'settled', 'not_earned')),
  status_reason          text,
  terms_note             text,
  created_by             text NOT NULL REFERENCES users(id),
  created_at             timestamptz NOT NULL DEFAULT now()
);

-- How the commission is split between the payees. The shares of one mandate add up to 100 (checked by the service).
CREATE TABLE brokerage_shares (
  id               text PRIMARY KEY,
  mandate_id       text NOT NULL REFERENCES brokerage_mandates(id),
  organization_id  text NOT NULL REFERENCES organizations(id),
  share_pct        numeric(5,2) NOT NULL CHECK (share_pct > 0 AND share_pct <= 100),
  label            text NOT NULL,
  UNIQUE (mandate_id, organization_id)
);

-- The fee agreement (fee protection agreement), signed once per company: the payer, DGT and each payee. Simulated.
CREATE TABLE fee_agreement_signatures (
  id               text PRIMARY KEY,
  mandate_id       text NOT NULL REFERENCES brokerage_mandates(id),
  organization_id  text NOT NULL REFERENCES organizations(id),
  signer_user_id   text NOT NULL REFERENCES users(id),
  typed_name       text NOT NULL,
  evidence         text NOT NULL,
  signed_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (mandate_id, organization_id)
);

-- One fee record per payee, created when the earning event happens. DGT's own share is DGT's fee invoice to the payer;
-- another payee's share is a commission statement (settled between payer and payee, recorded here for the dossier).
CREATE TABLE fee_invoices (
  id                     text PRIMARY KEY,
  mandate_id             text NOT NULL REFERENCES brokerage_mandates(id),
  case_id                text NOT NULL REFERENCES cases(id),
  kind                   text NOT NULL CHECK (kind IN ('dgt_invoice', 'commission_statement')),
  number                 text NOT NULL UNIQUE,
  payee_organization_id  text NOT NULL REFERENCES organizations(id),
  payer_organization_id  text NOT NULL REFERENCES organizations(id),
  quantity_t             numeric(14,3) NOT NULL,
  rate                   numeric(12,2) NOT NULL,
  share_pct              numeric(5,2) NOT NULL,
  amount                 numeric(18,2) NOT NULL CHECK (amount >= 0),
  currency               text NOT NULL,
  earned_on              date NOT NULL,
  due_on                 date NOT NULL,
  status                 text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid')),
  created_at             timestamptz NOT NULL DEFAULT now(),
  UNIQUE (mandate_id, payee_organization_id)
);

-- Payment evidence for a fee record. One full payment per fee record; a bank reference counts once per payee.
CREATE TABLE fee_receipts (
  id               text PRIMARY KEY,
  fee_invoice_id   text NOT NULL UNIQUE REFERENCES fee_invoices(id),
  payee_organization_id text NOT NULL REFERENCES organizations(id),
  bank_reference   text NOT NULL,
  value_date       date NOT NULL,
  amount           numeric(18,2) NOT NULL,
  currency         text NOT NULL,
  recorded_by      text NOT NULL REFERENCES users(id),
  recorded_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (payee_organization_id, bank_reference)
);
