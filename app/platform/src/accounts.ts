import { SEED_ACCOUNTS } from './seed.js';

export function accountsTable(password: string): string {
  const lines = SEED_ACCOUNTS.map((a) => `  ${a.name.padEnd(11)} ${a.email.padEnd(32)} ${a.role.padEnd(18)} ${a.source}`);
  return [`Test accounts (all fictional; test password for every account: ${password})`, ...lines].join('\n');
}
