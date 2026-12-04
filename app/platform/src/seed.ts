// Seed data. Everything here is fictional.
// The five case people and companies come word for word from Diesel-Global-Trading-2027/CLAUDE.md,
// "One case across all screens and records". Records marked "fictional test data" were added for milestone 1 tests.
import type { Db, Queryable } from './db.js';
import { CASE_ROLE_PERMISSIONS, COMPANY_ADMIN_PERMISSIONS, DEFAULT_MEMBER_PERMISSIONS, OPERATOR_PERMISSIONS } from './authz.js';
import { hashPassword, newToken, sha256 } from './security.js';
import { sampleSpecificationPdf } from './samplePdf.js';
import { outbox } from './services/audit.js';
import { seedPilot } from './seedPilot.js';

export const CASE_ID = 'DGT-2027-027';

export const SEED_ACCOUNTS = [
  { id: 'usr_iris', name: 'Iris Chen', email: 'iris.chen@dgt.example', org: 'org_dgt', title: 'Operator', role: 'operator', source: 'CLAUDE.md' },
  { id: 'usr_mara', name: 'Mara Vale', email: 'mara.vale@deltafuels.example', org: 'org_delta', title: 'Buyer', role: 'buyer', source: 'CLAUDE.md' },
  { id: 'usr_leon', name: 'Leon Hart', email: 'leon.hart@northquay.example', org: 'org_northquay', title: 'Supplier', role: 'supplier', source: 'CLAUDE.md' },
  { id: 'usr_omar', name: 'Omar Reed', email: 'omar.reed@northquay.example', org: 'org_northquay', title: 'Seller finance', role: 'seller_finance', source: 'CLAUDE.md' },
  { id: 'usr_eva', name: 'Eva Noor', email: 'eva.noor@tideagency.example', org: 'org_tide', title: 'Introducing broker', role: 'broker', source: 'CLAUDE.md' },
  { id: 'usr_tom', name: 'Tom Ash', email: 'tom.ash@deltafuels.example', org: 'org_delta', title: 'Trading assistant', role: 'revoked member', source: 'fictional test data' },
  { id: 'usr_sofia', name: 'Sofia Park', email: 'sofia.park@granitebay.example', org: 'org_granite', title: 'Trader', role: 'unrelated company', source: 'fictional test data' },
  { id: 'usr_ines', name: 'Ines Duarte', email: 'ines.duarte@saltmarsh.example', org: 'org_saltmarsh', title: 'Supplier', role: 'rival supplier', source: 'fictional test data (milestone 2)' },
] as const;

const ORGS = [
  { id: 'org_dgt', name: 'DGT', country: 'Netherlands', reg: 'DGT-OPERATOR', op: true, note: 'Diesel Global Trading, network operator' },
  { id: 'org_delta', name: 'Delta Fuels', country: 'Netherlands', reg: 'FICT-NL-1001', op: false },
  { id: 'org_northquay', name: 'North Quay', country: 'United Kingdom', reg: 'FICT-UK-2002', op: false },
  { id: 'org_tide', name: 'Tide Agency', country: 'Belgium', reg: 'FICT-BE-3003', op: false },
  { id: 'org_granite', name: 'Granite Bay Petroleum', country: 'Norway', reg: 'FICT-NO-4004', op: false },
  { id: 'org_saltmarsh', name: 'Saltmarsh Energy', country: 'Portugal', reg: 'FICT-PT-6006', op: false },
];

const at = (d: string) => new Date(d).toISOString();

export async function seed(db: Db, password: string): Promise<{ pendingApplicationPath: string }> {
  const hash = await hashPassword(password);
  const pendingToken = newToken();
  await db.tx(async (q) => {
    for (const o of ORGS) {
      await q.query(`INSERT INTO organizations (id, name, country, registration_no, is_operator, status) VALUES ($1, $2, $3, $4, $5, 'approved')`, [o.id, o.name, o.country, o.reg, o.op]);
    }
    for (const u of SEED_ACCOUNTS) {
      const platform = u.role === 'operator' ? OPERATOR_PERMISSIONS : [];
      await q.query(`INSERT INTO users (id, full_name, email, password_hash, platform_permissions) VALUES ($1, $2, $3, $4, $5)`, [u.id, u.name, u.email, hash, platform]);
      const perms = ['usr_mara', 'usr_leon', 'usr_eva', 'usr_sofia', 'usr_ines'].includes(u.id) ? COMPANY_ADMIN_PERMISSIONS : DEFAULT_MEMBER_PERMISSIONS;
      await q.query(`INSERT INTO memberships (id, user_id, organization_id, job_title, permissions, status) VALUES ($1, $2, $3, $4, $5, 'active')`, [`mem_${u.id.slice(4)}`, u.id, u.org, u.title, perms]);
    }

    await q.query(
      `INSERT INTO cases (id, title, status, version, responsible_user_id, responsible_label, next_action_title, next_action_detail, next_action_button,
                          product, quantity_t, destination, window_from, window_to, quoted_price, pricing_basis, offer_revision, offer_organization_id,
                          attachment_state, contract_state, settlement_state)
       VALUES ($1, 'Rotterdam cargo desk', 'Offer under review', 4, 'usr_mara', 'Buyer · Mara Vale · Delta Fuels',
               'Review North Quay''s offer',
               'Leon Hart quoted $710/t. The offer names the sulfur limit but the agreed product specification sheet is missing. Return the offer with a reason.',
               'Request missing specification',
               'Diesel · sulfur ≤10 ppm. A complete agreed specification sheet is required.', 25000, 'Rotterdam', '2027-03-10', '2027-03-15',
               710, 'including freight', 'v1', 'org_northquay', 'Missing from v1', 'Awaiting offer selection', 'Awaiting delivery')`,
      [CASE_ID],
    );

    const assignments: [string, string, keyof typeof CASE_ROLE_PERMISSIONS][] = [
      ['usr_mara', 'org_delta', 'buyer'], ['usr_leon', 'org_northquay', 'supplier'], ['usr_omar', 'org_northquay', 'seller_finance'],
      ['usr_eva', 'org_tide', 'broker'], ['usr_tom', 'org_delta', 'buyer'],
    ];
    for (const [userId, orgId, role] of assignments) {
      await q.query(`INSERT INTO case_assignments (id, case_id, user_id, organization_id, case_role, permissions, status) VALUES ($1, $2, $3, $4, $5, $6, 'active')`,
        [`asg_${userId.slice(4)}`, CASE_ID, userId, orgId, role, CASE_ROLE_PERMISSIONS[role]]);
    }

    await q.query(`INSERT INTO introductions (id, case_id, broker_organization_id, broker_user_id, summary, introduced_at) VALUES ('intro_027', $1, 'org_tide', 'usr_eva', $2, $3)`,
      [CASE_ID, 'Eva Noor at Tide Agency introduced Delta Fuels (buyer) and North Quay (supplier) for a diesel cargo delivered to Rotterdam.', at('2026-11-16T10:00:00Z')]);
    await q.query(`INSERT INTO introduction_acknowledgements VALUES ('intro_027', 'org_delta', 'usr_mara', $1), ('intro_027', 'org_northquay', 'usr_leon', $2)`,
      [at('2026-11-17T09:30:00Z'), at('2026-11-18T14:10:00Z')]);

    const rfq = `REQUEST FOR QUOTATION - ${CASE_ID} (FICTIONAL SAMPLE RECORD)\n\nBuyer: Delta Fuels (Mara Vale)\nProduct: Diesel, maximum sulfur 10 ppm. A complete agreed specification sheet is required.\nQuantity: 25,000 metric tonnes\nDestination and window: Rotterdam, 10-15 March 2027\n\nAll people, companies, terms and dates are fictional.\n`;
    const offer = `OFFER ${CASE_ID} v1 - North Quay (FICTIONAL SAMPLE RECORD)\n\nSupplier: North Quay (Leon Hart)\nPrice: USD 710/t including freight\nQuantity: 25,000 metric tonnes, Rotterdam, 10-15 March 2027\nSpecification sheet: NOT ATTACHED\n\nAll people, companies, terms and dates are fictional.\n`;
    await q.query(`INSERT INTO documents (id, case_id, title, version, filename, mime_type, content, access_roles, owner_organization_id, uploaded_by) VALUES
      ('doc_rfq', $1, 'Request for quotation', 1, 'DGT-2027-027-RFQ.txt', 'text/plain; charset=utf-8', $2, $4, NULL, 'usr_mara'),
      ('doc_offer_v1', $1, 'North Quay offer v1 (no specification sheet)', 1, 'DGT-2027-027-offer-v1.txt', 'text/plain; charset=utf-8', $3, $4, 'org_northquay', 'usr_leon')`,
      [CASE_ID, Buffer.from(rfq), Buffer.from(offer), ['buyer', 'supplier', 'seller_finance']]);

    const history: [string, string, string, string, string | null, string | null, string][] = [
      ['2026-11-16T10:00:00Z', 'usr_eva', 'Eva Noor · Tide Agency', 'introduced', null, null, 'Eva Noor · Tide Agency introduced the parties.'],
      ['2026-11-19T08:00:00Z', 'usr_iris', 'Iris Chen · DGT', 'access_approved', null, null, 'Iris Chen approved their pilot access.'],
      ['2026-11-23T11:00:00Z', 'usr_mara', 'Mara Vale · Delta Fuels', 'rfq_issued', null, 'Request issued', 'Mara Vale issued the private request for 25,000 t delivered in Rotterdam.'],
      ['2026-11-27T15:20:00Z', 'usr_leon', 'Leon Hart · North Quay', 'offer_submitted', 'Request issued', 'Offer under review', 'v1 received without the specification sheet.'],
    ];
    let version = 0;
    for (const [when, uid, label, action, prior, next, message] of history) {
      version++;
      await q.query(`INSERT INTO audit_log (at, actor_user_id, actor_label, entity_type, entity_id, action, prior_status, new_status, case_id, case_version, details)
                     VALUES ($1, $2, $3, 'case', $4, $5, $6, $7, $4, $8, $9)`,
        [at(when), uid, label, CASE_ID, action, prior, next, version,
          JSON.stringify({ message, fictional: true, ...(action === 'offer_submitted' ? { offer_organization_id: 'org_northquay', offer_id: 'off_027_northquay', revision: 1 } : {}) })]);
    }

    await seedMilestone2(q);
    // Milestone 5: the first pilot cargo DGT-2027-P01 with DGT's brokerage mandate (working assumptions).
    await seedPilot(q);

    // Milestone 4: one internal event, so JARVIS checks the seeded offers on a fresh demo ("Attachment check" on v1).
    await outbox(q, { type: 'case.seeded', caseId: CASE_ID, entityType: 'case', entityId: CASE_ID, subject: 'Internal event: sample case seeded',
      body: 'Internal event for JARVIS (not a message).', internal: true });

    // Revoked member (fictional test data): Iris revoked Tom Ash's Delta Fuels membership.
    await q.query(`UPDATE memberships SET status = 'revoked', status_reason = 'Left Delta Fuels (fictional test data).' WHERE id = 'mem_tom'`);
    await q.query(`UPDATE case_assignments SET status = 'revoked' WHERE id = 'asg_tom'`);
    await q.query(`INSERT INTO audit_log (actor_user_id, actor_label, entity_type, entity_id, action, prior_status, new_status, reason)
                   VALUES ('usr_iris', 'Iris Chen', 'membership', 'mem_tom', 'revoked', 'active', 'revoked', 'Left Delta Fuels (fictional test data).')`);

    // A pending application waiting in the operator queue (fictional test data).
    await q.query(
      `INSERT INTO applications (id, reference, status, version, company_name, country, registration_no, website, commercial_roles, contact_name,
                                 contact_email, contact_title, summary, access_token_hash)
       VALUES ('app_seed_kestrel', 'APP-2027-0001', 'pending', 1, 'Kestrel Bunker Supply', 'Denmark', 'FICT-DK-5005', NULL, '{supplier}', 'Noah Lind',
               'noah.lind@kestrelbunker.example', 'Commercial director', 'Supplies ultra-low sulfur diesel cargoes into north-west European ports (fictional test data).', $1)`,
      [sha256(pendingToken)],
    );
    await q.query(`INSERT INTO application_revisions (application_id, version, data) SELECT id, 1, jsonb_build_object('company_name', company_name, 'country', country,
                   'registration_no', registration_no, 'website', website, 'commercial_roles', to_jsonb(commercial_roles), 'contact_name', contact_name,
                   'contact_email', contact_email, 'contact_title', contact_title, 'summary', summary) FROM applications WHERE id = 'app_seed_kestrel'`);
    await q.query(`INSERT INTO audit_log (actor_label, entity_type, entity_id, action, new_status) VALUES ('Applicant · Noah Lind', 'application', 'app_seed_kestrel', 'submitted', 'pending')`);
    await q.query(`INSERT INTO outbox_events (id, type, entity_type, entity_id, recipient_name, recipient_email, subject, body, link_path)
                   VALUES ('evt_seed_kestrel', 'application.received', 'application', 'app_seed_kestrel', 'Noah Lind', 'noah.lind@kestrelbunker.example',
                   'DGT application APP-2027-0001 received', $1, $2)`,
      ['Dear Noah Lind,\n\nDiesel Global Trading received the application for Kestrel Bunker Supply. Use your private status link to follow the review.\n\nDGT operations (local preview, not sent)', `/apply/status/${pendingToken}`]);
  });
  return { pendingApplicationPath: `/apply/status/${pendingToken}` };
}

/**
 * Milestone 2 records for DGT-2027-027: the RFQ, the invitations, North Quay's offer v1 (no specification sheet) and a
 * rival offer from Saltmarsh Energy (fictional test data, so two real offers can be compared). Safe to run twice:
 * it does nothing if the RFQ exists. Also runs on start-up for a database created by milestone 1.
 */
export async function seedMilestone2(q: Queryable): Promise<boolean> {
  if ((await q.query(`SELECT 1 FROM rfqs WHERE case_id = $1`, [CASE_ID])).rows.length) return false;
  if (!(await q.query(`SELECT 1 FROM cases WHERE id = $1`, [CASE_ID])).rows.length) return false;
  const roles = ['buyer', 'supplier', 'seller_finance'];
  // The rival supplier company and person (fictional test data). Skipped if a database already has the name.
  const hasRival = (await q.query(`SELECT 1 FROM organizations WHERE id = 'org_saltmarsh'`)).rows.length > 0;
  if (!hasRival && !(await q.query(`SELECT 1 FROM organizations WHERE lower(name) = 'saltmarsh energy'`)).rows.length) {
    const hash = (await q.query<{ password_hash: string }>(`SELECT password_hash FROM users WHERE id = 'usr_leon'`)).rows[0].password_hash;
    await q.query(`INSERT INTO organizations (id, name, country, registration_no, is_operator, status) VALUES ('org_saltmarsh', 'Saltmarsh Energy', 'Portugal', 'FICT-PT-6006', false, 'approved')`);
    await q.query(`INSERT INTO users (id, full_name, email, password_hash) VALUES ('usr_ines', 'Ines Duarte', 'ines.duarte@saltmarsh.example', $1) ON CONFLICT (id) DO NOTHING`, [hash]);
    await q.query(`INSERT INTO memberships (id, user_id, organization_id, job_title, permissions, status) VALUES ('mem_ines', 'usr_ines', 'org_saltmarsh', 'Supplier', $1, 'active')`, [COMPANY_ADMIN_PERMISSIONS]);
  }
  const rival = (await q.query(`SELECT 1 FROM memberships WHERE id = 'mem_ines'`)).rows.length > 0;

  await q.query(`INSERT INTO rfqs (id, case_id, buyer_organization_id, created_by, product, quantity_t, destination, window_from, window_to, reply_deadline, notes, status, document_id, created_at)
                 VALUES ('rfq_027', $1, 'org_delta', 'usr_mara', 'Diesel · sulfur ≤10 ppm. A complete agreed specification sheet is required.', 25000, 'Rotterdam',
                         '2027-03-10', '2027-03-15', '2027-01-15', 'Delivered price including freight. Attach the complete product specification sheet.', 'open', 'doc_rfq', $2)`,
    [CASE_ID, at('2026-11-23T11:00:00Z')]);
  await q.query(`INSERT INTO rfq_invitations (id, rfq_id, organization_id, invited_user_id, invited_by, created_at) VALUES ('rinv_027_northquay', 'rfq_027', 'org_northquay', 'usr_leon', 'usr_mara', $1)`, [at('2026-11-23T11:05:00Z')]);
  await q.query(`INSERT INTO offers (id, rfq_id, case_id, organization_id, status, current_revision, created_at) VALUES ('off_027_northquay', 'rfq_027', $1, 'org_northquay', 'under_review', 1, $2)`,
    [CASE_ID, at('2026-11-27T15:20:00Z')]);
  await q.query(`INSERT INTO offer_revisions (id, offer_id, revision, price, currency, delivery_basis, freight, valid_until, payment_terms, specification, spec_document_id, offer_document_id, submitted_by, submitted_at)
                 VALUES ('rev_027_northquay_1', 'off_027_northquay', 1, 710, 'USD', 'Delivered Rotterdam', 'included', '2027-01-31', 'Payment 30 days after delivery against invoice',
                         'Diesel, maximum sulfur 10 ppm. Full specification sheet to follow.', NULL, 'doc_offer_v1', 'usr_leon', $1)`, [at('2026-11-27T15:20:00Z')]);

  if (rival) {
    await q.query(`INSERT INTO case_assignments (id, case_id, user_id, organization_id, case_role, permissions, status) VALUES ('asg_ines', $1, 'usr_ines', 'org_saltmarsh', 'supplier', $2, 'active')
                   ON CONFLICT (case_id, user_id) DO NOTHING`, [CASE_ID, CASE_ROLE_PERMISSIONS.supplier]);
    await q.query(`INSERT INTO rfq_invitations (id, rfq_id, organization_id, invited_user_id, invited_by, created_at) VALUES ('rinv_027_saltmarsh', 'rfq_027', 'org_saltmarsh', 'usr_ines', 'usr_mara', $1)`, [at('2026-11-23T11:10:00Z')]);
    const spec = sampleSpecificationPdf();
    const offer = `OFFER ${CASE_ID} v1 - Saltmarsh Energy (FICTIONAL TEST DATA)\n\nSupplier: Saltmarsh Energy (Ines Duarte)\nPrice: USD 724/t including freight\nDelivery basis: Delivered Rotterdam\nValid until: 2027-01-20\nPayment terms: Payment 15 days after delivery\nSpecification sheet: ATTACHED\n\nAll people, companies, terms and dates are fictional.\n`;
    await q.query(`INSERT INTO documents (id, case_id, title, version, filename, mime_type, content, access_roles, owner_organization_id, uploaded_by) VALUES
      ('doc_saltmarsh_offer_v1', $1, 'Saltmarsh Energy offer v1', 1, 'DGT-2027-027-org_saltmarsh-offer-v1.txt', 'text/plain; charset=utf-8', $2, $4, 'org_saltmarsh', 'usr_ines'),
      ('doc_saltmarsh_spec_v1', $1, 'Saltmarsh Energy specification sheet (v1)', 1, 'DGT-2027-027-org_saltmarsh-specification-v1.pdf', 'application/pdf', $3, $4, 'org_saltmarsh', 'usr_ines')`,
      [CASE_ID, Buffer.from(offer), spec, roles]);
    await q.query(`INSERT INTO offers (id, rfq_id, case_id, organization_id, status, current_revision, created_at) VALUES ('off_027_saltmarsh', 'rfq_027', $1, 'org_saltmarsh', 'under_review', 1, $2)`,
      [CASE_ID, at('2026-11-28T09:40:00Z')]);
    await q.query(`INSERT INTO offer_revisions (id, offer_id, revision, price, currency, delivery_basis, freight, valid_until, payment_terms, specification, spec_document_id, offer_document_id, submitted_by, submitted_at)
                   VALUES ('rev_027_saltmarsh_1', 'off_027_saltmarsh', 1, 724, 'USD', 'Delivered Rotterdam', 'included', '2027-01-20', 'Payment 15 days after delivery',
                           'Diesel, maximum sulfur 10 ppm, sheet attached (fictional test data).', 'doc_saltmarsh_spec_v1', 'doc_saltmarsh_offer_v1', 'usr_ines', $1)`, [at('2026-11-28T09:40:00Z')]);
    const v = (await q.query<{ version: number }>(`SELECT version FROM cases WHERE id = $1`, [CASE_ID])).rows[0].version;
    await q.query(`INSERT INTO audit_log (at, actor_user_id, actor_label, entity_type, entity_id, action, prior_status, new_status, case_id, case_version, details)
                   VALUES ($1, 'usr_ines', 'Ines Duarte · Saltmarsh Energy', 'case', $2, 'offer_submitted', 'Offer under review', 'Offer under review', $2, $3, $4)`,
      [at('2026-11-28T09:40:00Z'), CASE_ID, v, JSON.stringify({ message: 'Saltmarsh Energy submitted v1 with the specification sheet (fictional test data).', fictional: true, offer_organization_id: 'org_saltmarsh', offer_id: 'off_027_saltmarsh', revision: 1 })]);
  }
  return true;
}

export async function isSeeded(q: Queryable): Promise<boolean> {
  try {
    const { rows } = await q.query(`SELECT 1 FROM cases WHERE id = $1`, [CASE_ID]);
    return rows.length > 0;
  } catch {
    return false;
  }
}
