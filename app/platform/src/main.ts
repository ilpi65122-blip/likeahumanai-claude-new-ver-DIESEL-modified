// Starts the DGT platform (VPS 1) on this computer. Nothing is deployed and nothing is sent.
import { loadEnvFile, readConfig } from './config.js';
import { migrate } from './db.js';
import { openDatabase } from './open.js';
import { isSeeded, seed, seedMilestone2 } from './seed.js';
import { PILOT_CASE_ID, seedPilot } from './seedPilot.js';
import { buildServer } from './server.js';
import { accountsTable } from './accounts.js';
import { upgradeAwardedCases } from './services/settlement.js';
import { registerServiceToken } from './services/jarvis.js';
import { ensureJarvisToken } from './jarvisToken.js';

loadEnvFile();
const config = readConfig();
const db = await openDatabase(config);
await migrate(db);
if (!(await isSeeded(db))) {
  await seed(db, config.seedPassword);
  console.log('Seeded the fictional sample data (case DGT-2027-027).');
} else if (await db.tx((q) => seedMilestone2(q))) {
  console.log('Added the milestone 2 sample records (RFQ and offers on DGT-2027-027).');
}
// Milestone 5: the first pilot cargo, added to a database created by an earlier milestone.
if (await db.tx((q) => seedPilot(q))) console.log(`Added the first pilot cargo ${PILOT_CASE_ID} (Ronifica, Santos, Mr WHO) with DGT's brokerage mandate.`);
// Milestone 3: a case awarded in milestone 2 gets its draft contract and the new next action.
const upgraded = await upgradeAwardedCases(db);
if (upgraded) console.log(`Drafted the contract for ${upgraded} awarded case(s) (milestone 3).`);
// Milestone 4: the JARVIS service token (hash stored; the token itself never goes to Git).
const jt = ensureJarvisToken(config);
await registerServiceToken(db, jt.token, 'JARVIS worker', { replace: true });
const app = await buildServer({ db, config });
await app.listen({ port: config.port, host: config.host });
const url = `http://localhost:${config.port}`;
console.log(`\nDiesel Global Trading 2027 is running at ${url}`);
console.log(`Database: ${db.label}`);
console.log('Live messaging, payments and deployment: OFF (messages appear only in the local preview).');
if (config.devPreview) console.log(`Local message preview: ${url}/dev/outbox`);
console.log(`JARVIS: start it in a second window with "npm run jarvis" (service token from ${jt.source}). The platform works without it.`);
console.log(`\n${accountsTable(config.seedPassword)}\n\nPress Ctrl+C to stop.`);

const stop = async () => {
  await app.close();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
