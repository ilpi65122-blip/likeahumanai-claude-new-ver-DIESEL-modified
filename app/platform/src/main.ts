// Starts the DGT platform (VPS 1) on this computer. Nothing is deployed and nothing is sent.
import { loadEnvFile, readConfig } from './config.js';
import { migrate } from './db.js';
import { openDatabase } from './open.js';
import { isSeeded, seed } from './seed.js';
import { buildServer } from './server.js';
import { accountsTable } from './accounts.js';

loadEnvFile();
const config = readConfig();
const db = await openDatabase(config);
await migrate(db);
if (!(await isSeeded(db))) {
  await seed(db, config.seedPassword);
  console.log('Seeded the fictional sample data (case DGT-2027-027).');
}
const app = await buildServer({ db, config });
await app.listen({ port: config.port, host: config.host });
const url = `http://localhost:${config.port}`;
console.log(`\nDiesel Global Trading 2027 is running at ${url}`);
console.log(`Database: ${db.label}`);
console.log('Live messaging, payments and deployment: OFF (messages appear only in the local preview).');
if (config.devPreview) console.log(`Local message preview: ${url}/dev/outbox`);
console.log(`\n${accountsTable(config.seedPassword)}\n\nPress Ctrl+C to stop.`);

const stop = async () => {
  await app.close();
  await db.close();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
