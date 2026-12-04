-- Milestone 4: JARVIS (VPS 2) email intake, attachment checks, source-linked drafts, human review and safe retries.
-- JARVIS has no database access: it reads committed events and permitted files through the scoped JARVIS API and
-- writes tasks and drafts back through it. Everything "exactly once" is enforced here by unique keys.

-- The event queue: the outbox rows written in the same transaction as each state change, now ordered (seq) and
-- stamped with the case version. Internal events (no recipient) are for JARVIS only, never shown as messages.
ALTER TABLE outbox_events ADD COLUMN seq bigserial;
CREATE UNIQUE INDEX outbox_events_seq ON outbox_events (seq);
ALTER TABLE outbox_events ADD COLUMN case_version integer;
ALTER TABLE outbox_events ADD COLUMN internal boolean NOT NULL DEFAULT false;
UPDATE outbox_events e SET case_version = c.version FROM cases c WHERE c.id = e.case_id;

CREATE FUNCTION outbox_case_version() RETURNS trigger AS $$
BEGIN
  IF NEW.case_id IS NOT NULL AND NEW.case_version IS NULL THEN
    SELECT version INTO NEW.case_version FROM cases WHERE id = NEW.case_id;
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER outbox_case_version BEFORE INSERT ON outbox_events FOR EACH ROW EXECUTE FUNCTION outbox_case_version();

-- The JARVIS service account: a user row with no password, no membership and no sign-in.
INSERT INTO users (id, full_name, email, password_hash, platform_permissions)
VALUES ('usr_jarvis', 'JARVIS · service account', 'jarvis@dgt.invalid', '!no-sign-in', '{}')
ON CONFLICT (id) DO NOTHING;

-- Service tokens (hash only). The token gives the JARVIS routes and nothing else.
CREATE TABLE service_tokens (
  token_hash      text PRIMARY KEY,
  user_id         text NOT NULL REFERENCES users(id),
  label           text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
);

-- Worker state kept by the platform: cursor and heartbeat. An existing database starts at its newest event,
-- so earlier events are not replayed as new work (a fresh or reset demo starts at 0).
CREATE TABLE jarvis_state (
  id              text PRIMARY KEY DEFAULT 'jarvis',
  cursor_seq      bigint NOT NULL DEFAULT 0,
  last_heartbeat  timestamptz,
  worker_info     jsonb NOT NULL DEFAULT '{}'
);
INSERT INTO jarvis_state (id, cursor_seq) SELECT 'jarvis', COALESCE(MAX(seq), 0) FROM outbox_events;

-- One row per event JARVIS acknowledged: a replayed acknowledgement finds it and does nothing.
CREATE TABLE jarvis_event_acks (
  event_id        text PRIMARY KEY REFERENCES outbox_events(id),
  seq             bigint NOT NULL,
  result          text NOT NULL,
  acked_at        timestamptz NOT NULL DEFAULT now()
);

-- Simulated inbound email, stored once per provider message ID.
CREATE TABLE inbound_emails (
  id              text PRIMARY KEY,
  provider_message_id text NOT NULL UNIQUE,
  from_address    text NOT NULL,
  to_address      text NOT NULL,
  subject         text NOT NULL,
  body            text NOT NULL,
  received_at     timestamptz NOT NULL,
  status          text NOT NULL CHECK (status IN ('matched', 'manual_review', 'dismissed')),
  review_reason   text,
  case_id         text REFERENCES cases(id),
  sender_user_id  text REFERENCES users(id),
  sender_organization_id text REFERENCES organizations(id),
  resolved_by     text REFERENCES users(id),
  resolved_at     timestamptz,
  resolution_note text,
  simulated       boolean NOT NULL DEFAULT true,
  version         integer NOT NULL DEFAULT 1,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'matched' OR (case_id IS NOT NULL AND sender_user_id IS NOT NULL AND sender_organization_id IS NOT NULL))
);

-- Original attachments of inbound email, kept unchanged with their checksum.
CREATE TABLE inbound_attachments (
  id              text PRIMARY KEY,
  email_id        text NOT NULL REFERENCES inbound_emails(id),
  position        integer NOT NULL,
  filename        text NOT NULL,
  mime_type       text NOT NULL,
  size_bytes      integer NOT NULL,
  sha256          text NOT NULL,
  content         bytea NOT NULL,
  check_result    jsonb NOT NULL DEFAULT '{}',
  used_by_revision_id text REFERENCES offer_revisions(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (email_id, position)
);

-- JARVIS tasks. One per (source, kind): source_key is the event ID, the email ID, or "case@vN" for a handoff.
-- Visibility: the operator always; the buyer when buyer_visible; supplier-side users only of owner_organization_id.
CREATE TABLE jarvis_tasks (
  id              text PRIMARY KEY,
  kind            text NOT NULL CHECK (kind IN ('attachment_check', 'revision_comparison', 'evidence_received', 'case_handoff', 'queue_clear')),
  source_key      text NOT NULL,
  source_event_id text REFERENCES outbox_events(id),
  source_email_id text REFERENCES inbound_emails(id),
  case_id         text REFERENCES cases(id),
  case_version    integer,
  agent           text NOT NULL CHECK (agent IN ('inbox', 'document', 'operations')),
  title           text NOT NULL,
  detail          text NOT NULL,
  findings        jsonb NOT NULL DEFAULT '[]',
  sources         jsonb NOT NULL DEFAULT '[]',
  buyer_visible   boolean NOT NULL DEFAULT false,
  owner_organization_id text REFERENCES organizations(id),
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'dismissed')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_key, kind)
);

-- Drafts for a human reviewer. One per (task, audience). JARVIS never approves.
CREATE TABLE jarvis_drafts (
  id              text PRIMARY KEY,
  task_id         text NOT NULL REFERENCES jarvis_tasks(id),
  case_id         text REFERENCES cases(id),
  kind            text NOT NULL CHECK (kind IN ('correction_request', 'evidence_received', 'revision_comparison', 'case_handoff')),
  audience_user_id text NOT NULL REFERENCES users(id),
  reviewer_user_id text NOT NULL REFERENCES users(id),
  subject         text NOT NULL,
  body            text NOT NULL,
  original_subject text NOT NULL,
  original_body   text NOT NULL,
  sources         jsonb NOT NULL DEFAULT '[]',
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'noted', 'superseded', 'blocked')),
  status_reason   text,
  decided_by      text REFERENCES users(id),
  decided_at      timestamptz,
  version         integer NOT NULL DEFAULT 1,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_id, audience_user_id)
);

-- One notification per approved draft, delivered by JARVIS through the simulated provider.
CREATE TABLE jarvis_notifications (
  id              text PRIMARY KEY,
  draft_id        text NOT NULL UNIQUE REFERENCES jarvis_drafts(id),
  case_id         text REFERENCES cases(id),
  recipient_user_id text NOT NULL REFERENCES users(id),
  recipient_email text NOT NULL,
  subject         text NOT NULL,
  body            text NOT NULL,
  outbox_event_id text NOT NULL REFERENCES outbox_events(id),
  status          text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'delivered', 'failed')),
  attempts        integer NOT NULL DEFAULT 0,
  provider_message_id text,
  last_error      text,
  version         integer NOT NULL DEFAULT 1,
  created_at      timestamptz NOT NULL DEFAULT now(),
  delivered_at    timestamptz
);

CREATE TABLE jarvis_delivery_attempts (
  id              bigserial PRIMARY KEY,
  notification_id text NOT NULL REFERENCES jarvis_notifications(id),
  attempt_key     text NOT NULL,
  result          text NOT NULL CHECK (result IN ('delivered', 'timeout', 'refused', 'receipt_found', 'receipt_missing', 'recipient_no_access', 'gave_up')),
  provider_message_id text,
  detail          text,
  at              timestamptz NOT NULL DEFAULT now(),
  UNIQUE (notification_id, attempt_key)
);
