import { SEED_ACCOUNTS } from './seed.js';
import { PILOT_ACCOUNTS, PILOT_CASE_ID } from './seedPilot.js';

export function accountsTable(password: string): string {
  const lines = SEED_ACCOUNTS.map((a) => `  ${a.name.padEnd(11)} ${a.email.padEnd(32)} ${a.role.padEnd(18)} ${a.source}`);
  const pilot = PILOT_ACCOUNTS.map((a) => `  ${a.name.padEnd(17)} ${a.email.padEnd(26)} ${a.role}`);
  return [`Test accounts (all fictional; test password for every account: ${password})`, ...lines, '',
    `First pilot cargo ${PILOT_CASE_ID} (placeholder accounts, same test password; terms are working assumptions)`, ...pilot].join('\n');
}
