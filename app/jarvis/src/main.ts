// JARVIS (VPS 2): a separate program. It has no database access and reaches the platform only through the JARVIS API.
// Start: npm run jarvis (after npm start in another window). Nothing real is sent or received.
import { loadEnvFile, readConfig } from './config.js';
import { createWorker } from './worker.js';
import { startPage } from './page.js';

loadEnvFile();
const config = readConfig();
const worker = createWorker(config);
const server = config.page ? startPage(config, worker) : null;
if (server) console.log(`JARVIS simulated mailbox: http://localhost:${config.port} (nothing is sent or received).`);
console.log(`Platform: ${config.platformUrl}. Press Ctrl+C to stop JARVIS; the platform keeps working.`);
const stop = () => { worker.stop(); server?.close(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
await worker.run();
server?.close();
process.exit(0);
