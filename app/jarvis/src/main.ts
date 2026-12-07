// JARVIS (VPS 2): a separate program. It has no database access and reaches the platform only through the JARVIS API.
// Start: npm run jarvis (after npm start in another window). By default the mailbox is simulated: nothing real is sent or
// received. JARVIS_MAIL_MODE=gmail in app/.env connects the real Gmail mailbox (see gmail.ts and SETUP-WINDOWS.md 5f).
import { loadEnvFile, readConfig, type JarvisConfig } from './config.js';
import { createWorker } from './worker.js';
import { startPage } from './page.js';

loadEnvFile();
let config: JarvisConfig;
try { config = readConfig(); } catch (e) {
  console.error(`JARVIS did not start: ${(e as Error).message}`);
  process.exit(1);
}
const worker = createWorker(config);
const server = config.page ? startPage(config, worker) : null;
if (server) console.log(config.mailMode === 'gmail'
  ? `JARVIS mailbox page: http://localhost:${config.port} (REAL Gmail ${config.gmail!.address}; sending: ${config.gmail!.send}).`
  : `JARVIS simulated mailbox: http://localhost:${config.port} (nothing is sent or received).`);
console.log(`Platform: ${config.platformUrl}. Press Ctrl+C to stop JARVIS; the platform keeps working.`);
const stop = () => { worker.stop(); server?.close(); void worker.close().finally(() => process.exit(0)); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
await worker.run();
server?.close();
await worker.close();
process.exit(0);
