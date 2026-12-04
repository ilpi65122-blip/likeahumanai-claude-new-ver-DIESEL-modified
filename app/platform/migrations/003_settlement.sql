-- Milestone 3: the cargo dossier after the award. One contract per case with immutable versions, a buyer and a seller
-- signature on the same version, discharge records, the buyer's acceptance, one cargo invoice, bank receipt evidence
-- with one allocation each, exceptions with a reviewer, and closure. Runs on PostgreSQL 16+ and on PGlite unchanged.
-- Signatures are simulated (typed name + confirmation). No money moves: receipts are recorded evidence only.

ALTER TABLE cases ADD COLUMN closed_at timestamptz;
ALTER TABLE cases ADD COLUMN closed_by text REFERENCES users(id);

-- One contract per case, opened by the award. current_version moves only before the first signature.
CREATE TABLE contracts (
  id              text PRIMARY KEY,
  case_id         text NOT NULL UNIQUE REFERENCES cases(id),
  award_id        text NOT NULL UNIQUE REFERENCES awards(id),
  buyer_organization_id  text NOT NULL REFERENCES organizations(id),
  seller_organization_id text NOT NULL REFERENCES organizations(id),
  current_version integer NOT NULL DEFAULT 1,
  status          text NOT NULL CHECK (status IN ('draft', 'buyer_signed', 'signed')),
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- Every contract version, drafted from the selected revision. Never updated or deleted.
CREATE TABLE contract_versions (
  id              text PRIMARY KEY,
  contract_id     text NOT NULL REFERENCES contracts(id),
  case_id         text NOT NULL REFERENCES cases(id),
  version         integer NOT NULL CHECK (version >= 1),
  revision_id     text NOT NULL REFERENCES offer_revisions(id),
  product         text NOT NULL,
  specification   text NOT NULL,
  spec_document_id text REFERENCES documents(id),
  quantity_t      numeric(14,3) NOT NULL CHECK (quantity_t > 0),
  quantity_unit   text NOT NULL DEFAULT 't',
  destination     text NOT NULL,
  window_from     date NOT NULL,
  window_to       date NOT NULL,
  delivery_basis  text NOT NULL,
  freight         text NOT NULL,
  price           numeric(14,2) NOT NULL CHECK (price > 0),
  currency        text NOT NULL,
  price_unit      text NOT NULL DEFAULT 't',
  payment_terms   text NOT NULL,
  total_amount    numeric(18,2) NOT NULL,
  additional_clauses text,
  reason          text,
  document_id     text NOT NULL REFERENCES documents(id),
  created_by      text NOT NULL REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contract_id, version),
  UNIQUE (id, contract_id)
);

-- One buyer and one seller signature per contract, both on the same version (trigger below). Simulated signatures.
CREATE TABLE contract_signatures (
  id              text PRIMARY KEY,
  contract_id     text NOT NULL REFERENCES contracts(id),
  contract_version_id text NOT NULL,
  case_id         text NOT NULL REFERENCES cases(id),
  side            text NOT NULL CHECK (side IN ('buyer', 'seller')),
  signer_user_id  text NOT NULL REFERENCES users(id),
  organization_id text NOT NULL REFERENCES organizations(id),
  typed_name      text NOT NULL,
  evidence        text NOT NULL,
  simulated       boolean NOT NULL DEFAULT true CHECK (simulated),
  signed_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contract_id, side),
  FOREIGN KEY (contract_version_id, contract_id) REFERENCES contract_versions (id, contract_id)
);

-- Discharge records: what the supplier says was delivered. Kept apart from the ordered and the accepted quantity.
CREATE TABLE discharges (
  id              text PRIMARY KEY,
  case_id         text NOT NULL REFERENCES cases(id),
  contract_id     text NOT NULL REFERENCES contracts(id),
  vessel          text NOT NULL,
  location        text NOT NULL,
  discharge_date  date NOT NULL,
  quantity_t      numeric(14,3) NOT NULL CHECK (quantity_t > 0),
  quantity_unit   text NOT NULL DEFAULT 't',
  document_id     text NOT NULL REFERENCES documents(id),
  recorded_by     text NOT NULL REFERENCES users(id),
  recorded_at     timestamptz NOT NULL DEFAULT now()
);

-- Exceptions: a delivery discrepancy or a payment shortfall, each with a reviewer. An open one blocks closure.
CREATE TABLE case_exceptions (
  id              text PRIMARY KEY,
  case_id         text NOT NULL REFERENCES cases(id),
  kind            text NOT NULL CHECK (kind IN ('delivery', 'payment_shortfall')),
  status          text NOT NULL CHECK (status IN ('open', 'resolved')),
  reason          text NOT NULL,
  raised_by       text REFERENCES users(id),
  raised_at       timestamptz NOT NULL DEFAULT now(),
  reviewer_user_id text REFERENCES users(id),
  resolution      text,
  agreed_quantity_t numeric(14,3) CHECK (agreed_quantity_t IS NULL OR agreed_quantity_t > 0),
  resolved_by     text REFERENCES users(id),
  resolved_at     timestamptz
);
CREATE UNIQUE INDEX case_exceptions_one_open ON case_exceptions (case_id, kind) WHERE status = 'open';

-- The buyer's acceptance of the delivered quantity. One per case. Never updated or deleted.
CREATE TABLE delivery_acceptances (
  id              text PRIMARY KEY,
  case_id         text NOT NULL UNIQUE REFERENCES cases(id),
  contract_id     text NOT NULL REFERENCES contracts(id),
  ordered_quantity_t    numeric(14,3) NOT NULL,
  discharged_quantity_t numeric(14,3) NOT NULL,
  accepted_quantity_t   numeric(14,3) NOT NULL CHECK (accepted_quantity_t > 0),
  quantity_unit   text NOT NULL DEFAULT 't',
  exception_id    text REFERENCES case_exceptions(id),
  accepted_by     text NOT NULL REFERENCES users(id),
  accepted_at     timestamptz NOT NULL DEFAULT now()
);

-- The cargo invoice: issued by the seller to the buyer, once per case. Amount = accepted quantity x contract price.
CREATE TABLE invoices (
  id              text PRIMARY KEY,
  case_id         text NOT NULL REFERENCES cases(id),
  number          text NOT NULL UNIQUE,
  invoice_kind    text NOT NULL CHECK (invoice_kind IN ('cargo')),
  issuer_organization_id text NOT NULL REFERENCES organizations(id),
  payer_organization_id  text NOT NULL REFERENCES organizations(id),
  contract_id     text NOT NULL REFERENCES contracts(id),
  contract_version_id text NOT NULL REFERENCES contract_versions(id),
  quantity_t      numeric(14,3) NOT NULL CHECK (quantity_t > 0),
  quantity_unit   text NOT NULL DEFAULT 't',
  unit_price      numeric(14,2) NOT NULL CHECK (unit_price > 0),
  currency        text NOT NULL,
  amount          numeric(18,2) NOT NULL CHECK (amount > 0),
  issue_date      date NOT NULL,
  due_date        date NOT NULL CHECK (due_date >= issue_date),
  document_id     text NOT NULL REFERENCES documents(id),
  issued_by       text NOT NULL REFERENCES users(id),
  issued_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (case_id, invoice_kind)
);

-- Bank receipt evidence. A bank reference is recorded once per receiving company: a replayed receipt cannot count twice.
CREATE TABLE receipts (
  id              text PRIMARY KEY,
  case_id         text NOT NULL REFERENCES cases(id),
  receiving_organization_id text NOT NULL REFERENCES organizations(id),
  bank_reference  text NOT NULL,
  value_date      date NOT NULL,
  payer_name      text NOT NULL,
  amount          numeric(18,2) NOT NULL CHECK (amount > 0),
  currency        text NOT NULL,
  document_id     text NOT NULL REFERENCES documents(id),
  recorded_by     text NOT NULL REFERENCES users(id),
  recorded_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (receiving_organization_id, bank_reference)
);

-- Each receipt is allocated once, to one invoice.
CREATE TABLE payment_allocations (
  id              text PRIMARY KEY,
  receipt_id      text NOT NULL UNIQUE REFERENCES receipts(id),
  invoice_id      text NOT NULL REFERENCES invoices(id),
  amount          numeric(18,2) NOT NULL CHECK (amount > 0),
  currency        text NOT NULL,
  allocated_by    text NOT NULL REFERENCES users(id),
  allocated_at    timestamptz NOT NULL DEFAULT now()
);

-- Evidence is never changed or deleted.
CREATE TRIGGER contract_versions_immutable BEFORE UPDATE OR DELETE ON contract_versions FOR EACH ROW EXECUTE FUNCTION dgt_refuse_change();
CREATE TRIGGER contract_signatures_immutable BEFORE UPDATE OR DELETE ON contract_signatures FOR EACH ROW EXECUTE FUNCTION dgt_refuse_change();
CREATE TRIGGER discharges_immutable BEFORE UPDATE OR DELETE ON discharges FOR EACH ROW EXECUTE FUNCTION dgt_refuse_change();
CREATE TRIGGER delivery_acceptances_immutable BEFORE UPDATE OR DELETE ON delivery_acceptances FOR EACH ROW EXECUTE FUNCTION dgt_refuse_change();
CREATE TRIGGER invoices_immutable BEFORE UPDATE OR DELETE ON invoices FOR EACH ROW EXECUTE FUNCTION dgt_refuse_change();
CREATE TRIGGER receipts_immutable BEFORE UPDATE OR DELETE ON receipts FOR EACH ROW EXECUTE FUNCTION dgt_refuse_change();
CREATE TRIGGER payment_allocations_immutable BEFORE UPDATE OR DELETE ON payment_allocations FOR EACH ROW EXECUTE FUNCTION dgt_refuse_change();

-- Both signatures on one version: a signature must be on the contract's current version and on the same version as
-- any signature already recorded. No new contract version once anyone has signed.
CREATE FUNCTION dgt_signature_same_version() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cur_version_id text;
BEGIN
  SELECT v.id INTO cur_version_id FROM contracts c JOIN contract_versions v ON v.contract_id = c.id AND v.version = c.current_version
   WHERE c.id = NEW.contract_id;
  IF cur_version_id IS DISTINCT FROM NEW.contract_version_id THEN
    RAISE EXCEPTION 'A signature must be on the current contract version' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (SELECT 1 FROM contract_signatures s WHERE s.contract_id = NEW.contract_id AND s.contract_version_id <> NEW.contract_version_id) THEN
    RAISE EXCEPTION 'Both signatures must reference the same contract version' USING ERRCODE = 'P0002';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER contract_signatures_same_version BEFORE INSERT ON contract_signatures FOR EACH ROW EXECUTE FUNCTION dgt_signature_same_version();

CREATE FUNCTION dgt_contract_version_unsigned() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM contract_signatures s WHERE s.contract_id = NEW.contract_id) THEN
    RAISE EXCEPTION 'The contract is signed: no new version can be added' USING ERRCODE = 'P0002';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER contract_versions_unsigned BEFORE INSERT ON contract_versions FOR EACH ROW EXECUTE FUNCTION dgt_contract_version_unsigned();

-- An allocation never exceeds the invoice's open balance, and is in the invoice's currency (checked again in the database).
CREATE FUNCTION dgt_allocation_within_balance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  inv_amount numeric(18,2);
  inv_currency text;
  allocated numeric(18,2);
BEGIN
  SELECT amount, currency INTO inv_amount, inv_currency FROM invoices WHERE id = NEW.invoice_id;
  SELECT COALESCE(sum(amount), 0) INTO allocated FROM payment_allocations WHERE invoice_id = NEW.invoice_id;
  IF NEW.currency <> inv_currency THEN
    RAISE EXCEPTION 'Allocation currency differs from the invoice' USING ERRCODE = 'P0002';
  END IF;
  IF allocated + NEW.amount > inv_amount THEN
    RAISE EXCEPTION 'Allocation exceeds the open balance' USING ERRCODE = 'P0002';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER payment_allocations_within_balance BEFORE INSERT ON payment_allocations FOR EACH ROW EXECUTE FUNCTION dgt_allocation_within_balance();

CREATE INDEX discharges_case ON discharges (case_id);
CREATE INDEX receipts_case ON receipts (case_id);
CREATE INDEX payment_allocations_invoice ON payment_allocations (invoice_id);

-- New permissions for existing rows (a database created by milestones 1 and 2).
UPDATE case_assignments SET permissions = permissions || ARRAY['contract.view', 'contract.sign', 'contract.replace', 'delivery.view', 'delivery.accept', 'invoice.view', 'payment.view']
 WHERE case_role = 'buyer' AND NOT ('contract.view' = ANY(permissions));
UPDATE case_assignments SET permissions = permissions || ARRAY['contract.view', 'contract.sign', 'delivery.view', 'delivery.record', 'invoice.view', 'payment.view']
 WHERE case_role = 'supplier' AND NOT ('contract.view' = ANY(permissions));
UPDATE case_assignments SET permissions = permissions || ARRAY['contract.view', 'delivery.view', 'invoice.view', 'invoice.issue', 'payment.view', 'payment.record']
 WHERE case_role = 'seller_finance' AND NOT ('contract.view' = ANY(permissions));
