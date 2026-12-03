-- Milestone 1: company admission, named accounts, memberships, invitations, case access.
-- Runs on PostgreSQL 16+ and on PGlite (PostgreSQL compiled to WebAssembly) unchanged.

CREATE TABLE organizations (
  id              text PRIMARY KEY,
  name            text NOT NULL UNIQUE,
  country         text NOT NULL,
  registration_no text,
  website         text,
  phone           text,
  address         text,
  is_operator     boolean NOT NULL DEFAULT false,
  status          text NOT NULL CHECK (status IN ('approved', 'revoked')),
  status_reason   text,
  fictional       boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id              text PRIMARY KEY,
  full_name       text NOT NULL,
  email           text NOT NULL UNIQUE,
  password_hash   text NOT NULL,
  -- Platform permissions (operator duties). Empty for partners.
  platform_permissions text[] NOT NULL DEFAULT '{}',
  failed_logins   integer NOT NULL DEFAULT 0,
  locked_until    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- One membership per company/user pair. Company role is separate from individual permissions.
CREATE TABLE memberships (
  id              text PRIMARY KEY,
  user_id         text NOT NULL REFERENCES users(id),
  organization_id text NOT NULL REFERENCES organizations(id),
  job_title       text,
  permissions     text[] NOT NULL DEFAULT '{}',
  status          text NOT NULL CHECK (status IN ('active', 'revoked')),
  status_reason   text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, organization_id)
);

CREATE TABLE applications (
  id              text PRIMARY KEY,
  reference       text NOT NULL UNIQUE,
  status          text NOT NULL CHECK (status IN ('pending', 'approved', 'rejected')),
  version         integer NOT NULL DEFAULT 1,
  -- Current (latest submitted) values. Earlier submissions stay in application_revisions.
  company_name    text NOT NULL,
  country         text NOT NULL,
  registration_no text NOT NULL,
  website         text,
  commercial_roles text[] NOT NULL,
  contact_name    text NOT NULL,
  contact_email   text NOT NULL,
  contact_title   text NOT NULL,
  summary         text NOT NULL,
  rejection_reason text,
  decided_by      text REFERENCES users(id),
  decided_at      timestamptz,
  organization_id text REFERENCES organizations(id),
  access_token_hash text NOT NULL UNIQUE,
  fictional       boolean NOT NULL DEFAULT true,
  submitted_at    timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- Immutable copy of every submission (v1, v2, ...). Never updated.
CREATE TABLE application_revisions (
  application_id  text NOT NULL REFERENCES applications(id),
  version         integer NOT NULL,
  data            jsonb NOT NULL,
  submitted_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (application_id, version)
);

CREATE TABLE cases (
  id              text PRIMARY KEY,
  title           text NOT NULL,
  status          text NOT NULL,
  version         integer NOT NULL DEFAULT 1,
  responsible_user_id text REFERENCES users(id),
  responsible_label text NOT NULL,
  next_action_title text NOT NULL,
  next_action_detail text NOT NULL,
  next_action_button text NOT NULL,
  product         text NOT NULL,
  quantity_t      numeric(14,3) NOT NULL,
  quantity_unit   text NOT NULL DEFAULT 'metric tonnes',
  destination     text NOT NULL,
  window_from     date NOT NULL,
  window_to       date NOT NULL,
  quoted_price    numeric(14,2),
  price_currency  text NOT NULL DEFAULT 'USD',
  price_unit      text NOT NULL DEFAULT 't',
  pricing_basis   text,
  offer_revision  text,
  -- The company whose offer the quote fields describe. Rival suppliers never see them.
  offer_organization_id text REFERENCES organizations(id),
  attachment_state text,
  contract_state  text,
  settlement_state text,
  fictional       boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- Case access: who may open which case, in which role, with which action permissions, until when.
CREATE TABLE case_assignments (
  id              text PRIMARY KEY,
  case_id         text NOT NULL REFERENCES cases(id),
  user_id         text NOT NULL REFERENCES users(id),
  organization_id text NOT NULL REFERENCES organizations(id),
  case_role       text NOT NULL CHECK (case_role IN ('buyer', 'supplier', 'seller_finance', 'broker', 'operator')),
  permissions     text[] NOT NULL DEFAULT '{}',
  status          text NOT NULL CHECK (status IN ('active', 'revoked')),
  expires_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (case_id, user_id)
);

CREATE TABLE introductions (
  id              text PRIMARY KEY,
  case_id         text NOT NULL REFERENCES cases(id),
  broker_organization_id text NOT NULL REFERENCES organizations(id),
  broker_user_id  text NOT NULL REFERENCES users(id),
  summary         text NOT NULL,
  introduced_at   timestamptz NOT NULL
);

CREATE TABLE introduction_acknowledgements (
  introduction_id text NOT NULL REFERENCES introductions(id),
  organization_id text NOT NULL REFERENCES organizations(id),
  acknowledged_by text NOT NULL REFERENCES users(id),
  acknowledged_at timestamptz NOT NULL,
  PRIMARY KEY (introduction_id, organization_id)
);

-- Case documents with version and access scope (case roles allowed to download).
CREATE TABLE documents (
  id              text PRIMARY KEY,
  case_id         text NOT NULL REFERENCES cases(id),
  title           text NOT NULL,
  version         integer NOT NULL DEFAULT 1,
  filename        text NOT NULL,
  mime_type       text NOT NULL,
  content         bytea NOT NULL,
  access_roles    text[] NOT NULL,
  -- Set for a company's own submission (for example an offer): other supplier-side companies cannot open it.
  owner_organization_id text REFERENCES organizations(id),
  uploaded_by     text NOT NULL REFERENCES users(id),
  fictional       boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (case_id, filename, version)
);

CREATE TABLE invitations (
  id              text PRIMARY KEY,
  token_hash      text NOT NULL UNIQUE,
  organization_id text NOT NULL REFERENCES organizations(id),
  full_name       text NOT NULL,
  email           text NOT NULL,
  job_title       text,
  membership_permissions text[] NOT NULL DEFAULT '{}',
  case_id         text REFERENCES cases(id),
  case_role       text CHECK (case_role IN ('buyer', 'supplier', 'seller_finance', 'broker')),
  status          text NOT NULL CHECK (status IN ('pending', 'accepted', 'revoked')),
  status_reason   text,
  expires_at      timestamptz NOT NULL,
  created_by      text NOT NULL REFERENCES users(id),
  accepted_user_id text REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK ((case_id IS NULL) = (case_role IS NULL))
);

CREATE TABLE sessions (
  id_hash         text PRIMARY KEY,
  user_id         text NOT NULL REFERENCES users(id),
  csrf_token      text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL
);

-- Every state change: actor, time, reason, prior and new state, case version.
CREATE TABLE audit_log (
  id              bigserial PRIMARY KEY,
  at              timestamptz NOT NULL DEFAULT now(),
  actor_user_id   text REFERENCES users(id),
  actor_label     text NOT NULL,
  entity_type     text NOT NULL,
  entity_id       text NOT NULL,
  action          text NOT NULL,
  prior_status    text,
  new_status      text,
  reason          text,
  case_id         text REFERENCES cases(id),
  case_version    integer,
  details         jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX audit_log_entity ON audit_log (entity_type, entity_id);
CREATE INDEX audit_log_case ON audit_log (case_id);

-- Outbound events, written in the same transaction as the state change (outbox pattern).
-- Milestone 1 never sends anything: every message stays 'preview_only' (live messaging is disabled).
CREATE TABLE outbox_events (
  id              text PRIMARY KEY,
  type            text NOT NULL,
  case_id         text REFERENCES cases(id),
  entity_type     text NOT NULL,
  entity_id       text NOT NULL,
  entity_version  integer NOT NULL DEFAULT 1,
  recipient_name  text,
  recipient_email text,
  subject         text NOT NULL,
  body            text NOT NULL,
  link_path       text,
  delivery        text NOT NULL DEFAULT 'preview_only' CHECK (delivery IN ('preview_only')),
  created_at      timestamptz NOT NULL DEFAULT now()
);
