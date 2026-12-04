// Milestone 4: the JARVIS service token for the local demo. JARVIS_SERVICE_TOKEN wins; otherwise one token is generated
// once into app/.jarvis/service-token (ignored by Git), which the JARVIS program reads too. Only its hash is stored.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { jarvisDir, jarvisTokenFile, type Config } from './config.js';

export function ensureJarvisToken(config: Config): { token: string; source: string } {
  if (config.jarvisToken) return { token: config.jarvisToken, source: 'JARVIS_SERVICE_TOKEN' };
  if (existsSync(jarvisTokenFile)) {
    const t = readFileSync(jarvisTokenFile, 'utf8').trim();
    if (t.length >= 32) return { token: t, source: jarvisTokenFile };
  }
  mkdirSync(jarvisDir, { recursive: true });
  const token = randomBytes(32).toString('base64url');
  writeFileSync(jarvisTokenFile, token + '\n', { mode: 0o600 });
  return { token, source: `${jarvisTokenFile} (new)` };
}
