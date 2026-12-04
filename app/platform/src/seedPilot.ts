// Milestone 5: the first pilot cargo, DGT-2027-P01 (Geo, 2026-12-04). Companies from Geo: Ronifica (intermediary),
// Santos (seller), Mr WHO (buyer); terminal Rotterdam; route Buenos Aires; product diesel; usual delivery documents.
// Everything else is a working assumption or placeholder (decision-log.md, milestones/m5-pilot-broker/proposal.md):
// people are placeholder accounts (no names were given), price, dates and registration numbers are fictional.
// Kept apart from the demo case DGT-2027-027. Safe to run twice: does nothing if the case exists.
import type { Queryable } from './db.js';
import { CASE_ROLE_PERMISSIONS, COMPANY_ADMIN_PERMISSIONS, DEFAULT_MEMBER_PERMISSIONS } from './authz.js';
import { textPdf } from './samplePdf.js';

// Not DGT-2027-0NN, so the numbering of new requests (DGT-2027-028, ...) is unchanged.
export const PILOT_CASE_ID = 'DGT-2027-P01';

export const PILOT_ACCOUNTS = [
  { id: 'usr_who', name: 'Mr WHO', email: 'who@mrwho.example', org: 'org_mrwho', title: 'Buyer', role: 'pilot buyer', caseRole: 'buyer', admin: true },
  { id: 'usr_santos_sig', name: 'Santos Signatory', email: 'signatory@santos.example', org: 'org_santos', title: 'Trader and authorized signatory', role: 'pilot seller', caseRole: 'supplier', admin: true },
  { id: 'usr_santos_fin', name: 'Santos Finance', email: 'finance@santos.example', org: 'org_santos', title: 'Seller finance', role: 'pilot seller finance', caseRole: 'seller_finance', admin: false },
  { id: 'usr_ronifica', name: 'Ronifica Desk', email: 'desk@ronifica.example', org: 'org_ronifica', title: 'Intermediary', role: 'pilot intermediary', caseRole: 'broker', admin: true },
] as const;

const PILOT_ORGS = [
  { id: 'org_mrwho', name: 'Mr WHO', reg: 'PILOT-TO-CONFIRM-WHO' },
  { id: 'org_santos', name: 'Santos', reg: 'PILOT-TO-CONFIRM-SANTOS' },
  { id: 'org_ronifica', name: 'Ronifica', reg: 'PILOT-TO-CONFIRM-RONIFICA' },
];

/** The usual delivery documents for a CIF cargo (working assumption, proposal section 2). */
export const PILOT_DELIVERY_DOCUMENTS = [
  'Commercial invoice (seller)',
  'Bill of lading, full set',
  'Certificate of quality, independent inspector at the load port',
  'Certificate of quantity, same inspector',
  'Certificate of origin',
  'Cargo manifest',
  'Notice of readiness at the discharge port',
  'Independent inspector’s discharge (outturn) report, quantity and quality',
  'Terminal receipt confirming the cargo was taken into tank',
];

export function pilotSpecificationPdf(): Buffer {
  return textPdf([
    'FICTIONAL PILOT SAMPLE - NOT A REAL PRODUCT SPECIFICATION',
    '',
    `Product specification sheet - case ${PILOT_CASE_ID}`,
    'Seller: Santos   Buyer: Mr WHO   Intermediary: Ronifica',
    '',
    'Product: Diesel EN 590 (ultra-low sulfur road diesel)',
    'Sulfur content: maximum 10 mg/kg (10 ppm)',
    'Quantity: 25,000 metric tonnes +/- 5 % at seller\'s option',
    'Load: Rotterdam terminal   Discharge: Buenos Aires   Basis: CIF Buenos Aires',
    '',
    'Density, flash point, cetane, cold flow and other EN 590 limits are placeholders.',
    'The parties must agree the complete sheet and inspector before a real cargo.',
  ]);
}

const at = (d: string) => new Date(d).toISOString();

export async function seedPilot(q: Queryable): Promise<boolean> {
  if ((await q.query(`SELECT 1 FROM cases WHERE id = $1`, [PILOT_CASE_ID])).rows.length) return false;
  const dgt = (await q.query<{ id: string }>(`SELECT id FROM organizations WHERE is_operator ORDER BY id LIMIT 1`)).rows[0];
  const iris = (await q.query<{ id: string; password_hash: string }>(`SELECT id, password_hash FROM users WHERE id = 'usr_iris'`)).rows[0];
  if (!dgt || !iris) return false;
  // A company name may already exist on a database where someone applied with it; then the pilot is not seeded.
  const clash = (await q.query(`SELECT 1 FROM organizations WHERE lower(name) = ANY($1) AND id <> ALL($2)`,
    [PILOT_ORGS.map((o) => o.name.toLowerCase()), PILOT_ORGS.map((o) => o.id)])).rows.length;
  if (clash) return false;

  for (const o of PILOT_ORGS) {
    await q.query(`INSERT INTO organizations (id, name, country, registration_no, is_operator, status) VALUES ($1, $2, 'To confirm', $3, false, 'approved') ON CONFLICT (id) DO NOTHING`, [o.id, o.name, o.reg]);
  }
  for (const u of PILOT_ACCOUNTS) {
    // Same test password as the other sample accounts (it is never a real password).
    await q.query(`INSERT INTO users (id, full_name, email, password_hash) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO NOTHING`, [u.id, u.name, u.email, iris.password_hash]);
    await q.query(`INSERT INTO memberships (id, user_id, organization_id, job_title, permissions, status) VALUES ($1, $2, $3, $4, $5, 'active') ON CONFLICT DO NOTHING`,
      [`mem_${u.id.slice(4)}`, u.id, u.org, u.title, u.admin ? COMPANY_ADMIN_PERMISSIONS : DEFAULT_MEMBER_PERMISSIONS]);
  }

  const product = 'Diesel EN 590 · sulfur ≤10 ppm. A complete agreed specification sheet is required.';
  await q.query(
    `INSERT INTO cases (id, title, status, version, responsible_user_id, responsible_label, next_action_title, next_action_detail, next_action_button,
                        product, quantity_t, destination, window_from, window_to, quoted_price, pricing_basis, offer_revision, offer_organization_id,
                        attachment_state, contract_state, settlement_state)
     VALUES ($1, 'First pilot cargo · Rotterdam to Buenos Aires', 'Offer under review', 5, 'usr_who', 'Buyer · Mr WHO · Mr WHO',
             'Review Santos''s offer',
             'Santos quoted USD 745/t CIF Buenos Aires with the specification sheet attached. Check the sheet and select v1, or return it with a reason.',
             'Review the offer',
             $2, 25000, 'Buenos Aires', '2027-04-20', '2027-04-30', 745, 'CIF Buenos Aires', 'v1', 'org_santos', 'Attached to v1', 'Awaiting offer selection', 'Awaiting delivery')`,
    [PILOT_CASE_ID, product],
  );
  for (const u of PILOT_ACCOUNTS) {
    await q.query(`INSERT INTO case_assignments (id, case_id, user_id, organization_id, case_role, permissions, status) VALUES ($1, $2, $3, $4, $5, $6, 'active')`,
      [`asg_p01_${u.id.slice(4)}`, PILOT_CASE_ID, u.id, u.org, u.caseRole, CASE_ROLE_PERMISSIONS[u.caseRole]]);
  }

  await q.query(`INSERT INTO introductions (id, case_id, broker_organization_id, broker_user_id, summary, introduced_at) VALUES ('intro_p01', $1, 'org_ronifica', 'usr_ronifica', $2, $3)`,
    [PILOT_CASE_ID, 'Ronifica introduced Mr WHO (buyer) and Santos (seller) for a diesel cargo loading at the Rotterdam terminal for Buenos Aires.', at('2026-12-01T10:00:00Z')]);
  await q.query(`INSERT INTO introduction_acknowledgements VALUES ('intro_p01', 'org_mrwho', 'usr_who', $1), ('intro_p01', 'org_santos', 'usr_santos_sig', $2)`,
    [at('2026-12-02T09:00:00Z'), at('2026-12-02T11:00:00Z')]);

  const docs = PILOT_DELIVERY_DOCUMENTS.map((d, i) => `  ${i + 1}. ${d}`).join('\n');
  const rfqText = `REQUEST FOR QUOTATION - ${PILOT_CASE_ID} (PILOT, FICTIONAL TERMS)\n\nBuyer: Mr WHO\nProduct: ${product}\nQuantity: 25,000 metric tonnes +/- 5 % at seller's option\nLoad: Rotterdam terminal\nDischarge and window: Buenos Aires, 20-30 April 2027\nBasis: CIF Buenos Aires\nPayment: 100 % by documentary letter of credit or transfer against documents\n\nDelivery documents required:\n${docs}\n\nTerms are working assumptions until the parties agree them.\n`;
  const offerText = `OFFER ${PILOT_CASE_ID} v1 - Santos (PILOT, FICTIONAL TERMS)\n\nSeller: Santos\nPrice: USD 745/t CIF Buenos Aires (fictional, for testing only)\nQuantity: 25,000 metric tonnes +/- 5 %\nLoad: Rotterdam terminal, 1-5 April 2027\nDischarge: Buenos Aires, 20-30 April 2027\nSpecification sheet: ATTACHED\n\nTerms are working assumptions until the parties agree them.\n`;
  const roles = ['buyer', 'supplier', 'seller_finance'];
  await q.query(`INSERT INTO documents (id, case_id, title, version, filename, mime_type, content, access_roles, owner_organization_id, uploaded_by) VALUES
    ('doc_p01_rfq', $1, 'Request for quotation', 1, 'DGT-2027-P01-RFQ.txt', 'text/plain; charset=utf-8', $2, $5, NULL, 'usr_who'),
    ('doc_p01_offer_v1', $1, 'Santos offer v1', 1, 'DGT-2027-P01-offer-v1.txt', 'text/plain; charset=utf-8', $3, $5, 'org_santos', 'usr_santos_sig'),
    ('doc_p01_spec_v1', $1, 'Santos specification sheet (v1)', 1, 'DGT-2027-P01-specification-v1.pdf', 'application/pdf', $4, $5, 'org_santos', 'usr_santos_sig')`,
    [PILOT_CASE_ID, Buffer.from(rfqText), Buffer.from(offerText), pilotSpecificationPdf(), roles]);

  await q.query(`INSERT INTO rfqs (id, case_id, buyer_organization_id, created_by, product, quantity_t, destination, window_from, window_to, reply_deadline, notes, status, document_id, created_at)
                 VALUES ('rfq_p01', $1, 'org_mrwho', 'usr_who', $2, 25000, 'Buenos Aires', '2027-04-20', '2027-04-30', '2027-01-31', $3, 'open', 'doc_p01_rfq', $4)`,
    [PILOT_CASE_ID, product, `CIF Buenos Aires, loading at the Rotterdam terminal. Attach the complete EN 590 specification sheet. Delivery documents: ${PILOT_DELIVERY_DOCUMENTS.join('; ')}.`, at('2026-12-03T09:00:00Z')]);
  await q.query(`INSERT INTO rfq_invitations (id, rfq_id, organization_id, invited_user_id, invited_by, created_at) VALUES ('rinv_p01_santos', 'rfq_p01', 'org_santos', 'usr_santos_sig', 'usr_who', $1)`, [at('2026-12-03T09:05:00Z')]);
  await q.query(`INSERT INTO offers (id, rfq_id, case_id, organization_id, status, current_revision, created_at) VALUES ('off_p01_santos', 'rfq_p01', $1, 'org_santos', 'under_review', 1, $2)`,
    [PILOT_CASE_ID, at('2026-12-04T08:30:00Z')]);
  await q.query(`INSERT INTO offer_revisions (id, offer_id, revision, price, currency, delivery_basis, freight, valid_until, payment_terms, specification, spec_document_id, offer_document_id, submitted_by, submitted_at)
                 VALUES ('rev_p01_santos_1', 'off_p01_santos', 1, 745, 'USD', 'CIF Buenos Aires', 'included', '2027-02-28',
                         '100 % by documentary letter of credit or transfer against shipping documents', 'Diesel EN 590, maximum sulfur 10 ppm. Specification sheet attached.',
                         'doc_p01_spec_v1', 'doc_p01_offer_v1', 'usr_santos_sig', $1)`, [at('2026-12-04T08:30:00Z')]);

  // DGT's brokerage mandate (working assumption): Santos pays USD 2.00/t on the accepted quantity; DGT 25 %, Ronifica 75 %;
  // earned when the cargo payment is confirmed; due 15 days later. Fee agreement not yet signed.
  await q.query(`INSERT INTO brokerage_mandates (id, case_id, payer_organization_id, broker_organization_id, rate, currency, due_days, terms_note, created_by, created_at)
                 VALUES ('mdt_p01', $1, 'org_santos', $2, 2.00, 'USD', 15, $3, 'usr_iris', $4)`,
    [PILOT_CASE_ID, dgt.id, 'Working assumption (decision log, 4 December 2026): 25 % read as DGT\'s share of the commission, not 25 % of the cargo value. No commission if the cargo is not delivered or the contract is cancelled. No late fee in the pilot.', at('2026-12-04T09:00:00Z')]);
  await q.query(`INSERT INTO brokerage_shares (id, mandate_id, organization_id, share_pct, label) VALUES ('shr_p01_dgt', 'mdt_p01', $1, 25, 'Broker (DGT)'), ('shr_p01_ronifica', 'mdt_p01', 'org_ronifica', 75, 'Introducing intermediary')`, [dgt.id]);

  const history: [string, string, string, string, string | null, string | null, string, Record<string, unknown>][] = [
    ['2026-12-01T10:00:00Z', 'usr_ronifica', 'Ronifica Desk · Ronifica', 'introduced', null, null, 'Ronifica introduced the parties.', {}],
    ['2026-12-02T08:00:00Z', 'usr_iris', 'Iris Chen · DGT', 'access_approved', null, null, 'Iris Chen approved their pilot access.', {}],
    ['2026-12-03T09:00:00Z', 'usr_who', 'Mr WHO · Mr WHO', 'rfq_issued', null, 'Request issued', 'Mr WHO issued the private request for 25,000 t CIF Buenos Aires.', {}],
    ['2026-12-04T08:30:00Z', 'usr_santos_sig', 'Santos Signatory · Santos', 'offer_submitted', 'Request issued', 'Offer under review', 'v1 received with the specification sheet.',
      { offer_organization_id: 'org_santos', offer_id: 'off_p01_santos', revision: 1 }],
  ];
  let version = 0;
  for (const [when, uid, label, action, prior, next, message, extra] of history) {
    version++;
    await q.query(`INSERT INTO audit_log (at, actor_user_id, actor_label, entity_type, entity_id, action, prior_status, new_status, case_id, case_version, details)
                   VALUES ($1, $2, $3, 'case', $4, $5, $6, $7, $4, $8, $9)`,
      [at(when), uid, label, PILOT_CASE_ID, action, prior, next, version, JSON.stringify({ message, fictional: true, pilot: true, ...extra })]);
  }
  version++;
  await q.query(`INSERT INTO audit_log (at, actor_user_id, actor_label, entity_type, entity_id, action, new_status, case_id, case_version, details)
                 VALUES ($1, 'usr_iris', 'Iris Chen · DGT', 'brokerage_mandate', 'mdt_p01', 'mandate_recorded', 'awaiting_signatures', $2, $3, $4)`,
    [at('2026-12-04T09:00:00Z'), PILOT_CASE_ID, version, JSON.stringify({ message: 'Iris recorded DGT\'s brokerage mandate (USD 2.00/t, paid by Santos; DGT 25 %, Ronifica 75 %).', brokerage: true })]);
  return true;
}
