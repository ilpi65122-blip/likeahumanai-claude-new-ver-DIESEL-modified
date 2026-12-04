// The document agent's rules: compare a specification sheet with the case and the offer revision. No outside AI service.
import type { CaseContext, Revision } from './api.js';
import { readPdf } from './pdf.js';

export interface Finding { check: string; outcome: 'matches' | 'differs' | 'not_found' | 'ok' | 'problem'; text: string; }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const num = (s: string) => Number(s.replace(/,/g, ''));

/** "10-15 March 2027" style window, as the sample sheets write it. */
function windowText(from: string, to: string) {
  const a = new Date(`${from.slice(0, 10)}T00:00:00Z`), b = new Date(`${to.slice(0, 10)}T00:00:00Z`);
  return { day1: a.getUTCDate(), day2: b.getUTCDate(), month: MONTHS[b.getUTCMonth()], year: b.getUTCFullYear() };
}

export function checkSheet(content: Buffer, ctx: CaseContext, against: Revision | null): { readable: boolean; findings: Finding[] } {
  const pdf = readPdf(content);
  const findings: Finding[] = [];
  if (!pdf.isPdf || !pdf.readable) {
    findings.push({ check: 'File', outcome: 'problem', text: `Not readable: ${pdf.problem}.` });
    return { readable: false, findings };
  }
  const t = pdf.text;
  const label = against ? `v${against.revision}` : 'the offer';
  findings.push({ check: 'File', outcome: 'ok', text: 'Readable PDF.' });
  findings.push(t.includes(ctx.case.id)
    ? { check: 'Case ID', outcome: 'matches', text: `Names ${ctx.case.id}.` }
    : { check: 'Case ID', outcome: 'not_found', text: `${ctx.case.id} is not named in the sheet.` });
  const sulfur = /sulfur[^\n]*?(\d+(?:\.\d+)?)\s*(ppm|mg\/kg)/i.exec(t);
  findings.push(/diesel/i.test(t) && sulfur
    ? { check: 'Specification', outcome: 'ok', text: `Product specification present: diesel, sulfur maximum ${sulfur[1]} ${sulfur[2]}.` }
    : { check: 'Specification', outcome: 'not_found', text: 'No product specification (product and sulfur limit) found.' });
  const price = /(USD|EUR)\s*([\d,]+(?:\.\d+)?)\s*\/\s*t\b/i.exec(t);
  if (!against) findings.push({ check: 'Price', outcome: 'not_found', text: 'No offer revision to compare the price with.' });
  else if (!price) findings.push({ check: 'Price', outcome: 'not_found', text: `No price per tonne in the sheet (${label}: ${against.currency} ${num(against.price)}/t).` });
  else if (price[1].toUpperCase() === against.currency && num(price[2]) === num(against.price)) findings.push({ check: 'Price', outcome: 'matches', text: `${price[1].toUpperCase()} ${num(price[2])}/t matches ${label}.` });
  else findings.push({ check: 'Price', outcome: 'differs', text: `Differs from ${label}: sheet ${price[1].toUpperCase()} ${num(price[2])}/t, ${label} ${against.currency} ${num(against.price)}/t.` });
  const qty = /([\d,]+(?:\.\d+)?)\s*(?:metric tonnes|mt|t)\b/i.exec(t.replace(/\/\s*t\b/g, ''));
  if (!qty) findings.push({ check: 'Quantity', outcome: 'not_found', text: 'No quantity found.' });
  else if (num(qty[1]) === Number(ctx.case.quantity)) findings.push({ check: 'Quantity', outcome: 'matches', text: `${num(qty[1]).toLocaleString('en-US')} t matches the request.` });
  else findings.push({ check: 'Quantity', outcome: 'differs', text: `Differs from the request: sheet ${num(qty[1]).toLocaleString('en-US')} t, request ${Number(ctx.case.quantity).toLocaleString('en-US')} t.` });
  const w = windowText(ctx.case.windowFrom, ctx.case.windowTo);
  const wm = /(\d{1,2})\s*[-–]\s*(\d{1,2})\s+([A-Z][a-z]+)\s+(\d{4})/.exec(t);
  if (!wm) findings.push({ check: 'Delivery window', outcome: 'not_found', text: 'No delivery window found.' });
  else if (Number(wm[1]) === w.day1 && Number(wm[2]) === w.day2 && wm[3] === w.month && Number(wm[4]) === w.year) findings.push({ check: 'Delivery window', outcome: 'matches', text: `${wm[0]} matches the request.` });
  else findings.push({ check: 'Delivery window', outcome: 'differs', text: `Differs from the request: sheet ${wm[0]}, request ${w.day1}-${w.day2} ${w.month} ${w.year}.` });
  return { readable: true, findings };
}

/** v2 against v1: the commercial terms that should not change in a correction. */
export function compareRevisions(prev: Revision, cur: Revision): Finding[] {
  const out: Finding[] = [];
  const same = (check: string, a: string, b: string, show = (x: string) => x) =>
    out.push(a === b ? { check, outcome: 'matches', text: `${show(b)} matches v${prev.revision}.` } : { check, outcome: 'differs', text: `v${prev.revision} ${show(a)}, v${cur.revision} ${show(b)}.` });
  same('Price', `${prev.currency} ${num(prev.price)}`, `${cur.currency} ${num(cur.price)}`, (x) => `${x}/t`);
  same('Delivery basis', prev.deliveryBasis, cur.deliveryBasis);
  same('Freight', prev.freight, cur.freight);
  same('Valid until', prev.validUntil, cur.validUntil);
  same('Payment terms', prev.paymentTerms, cur.paymentTerms);
  out.push(cur.specDocumentId ? { check: 'Specification sheet', outcome: 'ok', text: `Attached to v${cur.revision}${prev.specDocumentId ? '' : ` (missing from v${prev.revision})`}.` }
    : { check: 'Specification sheet', outcome: 'not_found', text: `Still missing from v${cur.revision}.` });
  return out;
}

export const allMatch = (f: Finding[], checks: string[]) => checks.every((c) => f.some((x) => x.check === c && (x.outcome === 'matches' || x.outcome === 'ok')));
