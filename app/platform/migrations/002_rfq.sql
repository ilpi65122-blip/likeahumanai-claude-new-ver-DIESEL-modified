-- Milestone 2: private requests for quotation (RFQs), supplier invitations, offers with immutable revisions,
-- correction requests and one award per RFQ. Runs on PostgreSQL 16+ and on PGlite unchanged.

-- One case has one RFQ.
CREATE TABLE rfqs (
  id              text PRIMARY KEY,
  case_id         text NOT NULL UNIQUE REFERENCES cases(id),
  buyer_organization_id text NOT NULL REFERENCES organizations(id),
  created_by      text NOT NULL REFERENCES users(id),
  product         text NOT NULL,
  quantity_t      numeric(14,3) NOT NULL CHECK (quantity_t > 0),
  destination     text NOT NULL,
  window_from     date NOT NULL,
  window_to       date NOT NULL CHECK (window_to >= window_from),
  reply_deadline  date NOT NULL,
  notes           text,
  status          text NOT NULL CHECK (status IN ('open', 'awarded')),
  document_id     text REFERENCES documents(id),
  fictional       boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- The buyer invites a company by naming one of its active members. Only invited companies may quote.
CREATE TABLE rfq_invitations (
  id              text PRIMARY KEY,
  rfq_id          text NOT NULL REFERENCES rfqs(id),
  organization_id text NOT NULL REFERENCES organizations(id),
  invited_user_id text NOT NULL REFERENCES users(id),
  invited_by      text NOT NULL REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rfq_id, organization_id)
);

-- One offer per invited company per RFQ. The offer's content lives only in its revisions.
CREATE TABLE offers (
  id              text PRIMARY KEY,
  rfq_id          text NOT NULL REFERENCES rfqs(id),
  case_id         text NOT NULL REFERENCES cases(id),
  organization_id text NOT NULL REFERENCES organizations(id),
  status          text NOT NULL CHECK (status IN ('under_review', 'correction_requested', 'withdrawn', 'selected', 'not_selected')),
  current_revision integer NOT NULL,
  status_reason   text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rfq_id, organization_id)
);

-- Every submission (v1, v2, ...). Never updated or deleted: a trigger refuses it.
CREATE TABLE offer_revisions (
  id              text PRIMARY KEY,
  offer_id        text NOT NULL REFERENCES offers(id),
  revision        integer NOT NULL CHECK (revision >= 1),
  price           numeric(14,2) NOT NULL CHECK (price > 0),
  currency        text NOT NULL,
  price_unit      text NOT NULL DEFAULT 't',
  delivery_basis  text NOT NULL,
  freight         text NOT NULL CHECK (freight IN ('included', 'excluded')),
  valid_until     date NOT NULL,
  payment_terms   text NOT NULL,
  specification   text NOT NULL,
  spec_document_id  text REFERENCES documents(id),
  offer_document_id text REFERENCES documents(id),
  note            text,
  submitted_by    text NOT NULL REFERENCES users(id),
  submitted_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (offer_id, revision)
);

-- A buyer's request to correct one revision. The returned revision stays as it is.
CREATE TABLE correction_requests (
  id              text PRIMARY KEY,
  offer_id        text NOT NULL REFERENCES offers(id),
  revision_id     text NOT NULL UNIQUE REFERENCES offer_revisions(id),
  reason          text NOT NULL,
  requested_by    text NOT NULL REFERENCES users(id),
  requested_at    timestamptz NOT NULL DEFAULT now()
);

-- Exactly one award per RFQ (and per case), locked to one revision. Simultaneous selections: the second insert fails.
CREATE TABLE awards (
  id              text PRIMARY KEY,
  rfq_id          text NOT NULL UNIQUE REFERENCES rfqs(id),
  case_id         text NOT NULL UNIQUE REFERENCES cases(id),
  offer_id        text NOT NULL REFERENCES offers(id),
  revision_id     text NOT NULL REFERENCES offer_revisions(id),
  selected_by     text NOT NULL REFERENCES users(id),
  selected_at     timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION dgt_refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Immutable record: % rows cannot be changed or deleted', TG_TABLE_NAME USING ERRCODE = 'P0001';
END;
$$;

CREATE TRIGGER offer_revisions_immutable BEFORE UPDATE OR DELETE ON offer_revisions FOR EACH ROW EXECUTE FUNCTION dgt_refuse_change();
CREATE TRIGGER correction_requests_immutable BEFORE UPDATE OR DELETE ON correction_requests FOR EACH ROW EXECUTE FUNCTION dgt_refuse_change();
CREATE TRIGGER awards_immutable BEFORE UPDATE OR DELETE ON awards FOR EACH ROW EXECUTE FUNCTION dgt_refuse_change();
-- Documents are versioned evidence: a new version is a new row, never an overwrite.
CREATE TRIGGER documents_immutable BEFORE UPDATE OR DELETE ON documents FOR EACH ROW EXECUTE FUNCTION dgt_refuse_change();

CREATE INDEX offers_case ON offers (case_id);
CREATE INDEX offer_revisions_offer ON offer_revisions (offer_id);

-- New permissions for existing rows (a database created by milestone 1).
UPDATE case_assignments SET permissions = permissions || ARRAY['offer.view', 'rfq.invite', 'offer.request_correction', 'offer.select']
 WHERE case_role = 'buyer';
UPDATE case_assignments SET permissions = permissions || ARRAY['offer.view', 'offer.submit', 'offer.withdraw']
 WHERE case_role = 'supplier';
UPDATE case_assignments SET permissions = permissions || ARRAY['offer.view']
 WHERE case_role = 'seller_finance';
UPDATE memberships SET permissions = permissions || ARRAY['rfq.create']
 WHERE 'company.edit' = ANY(permissions) AND NOT ('rfq.create' = ANY(permissions));
