// `npm run jarvis:check-gmail`: tries the Gmail settings in app/.env without starting JARVIS and without changing or
// sending anything. It logs in over IMAP and SMTP, counts the inbox messages JARVIS would read, and stops.
import { loadEnvFile, readConfig, readGmail } from './config.js';
import { GmailMailbox, createGmailTransport } from './gmail.js';
import { SimulatedMailbox } from './provider.js';
import nodemailer from 'nodemailer';

loadEnvFile();
try {
  const g = readGmail();
  const c = readConfig({ ...process.env, JARVIS_MAIL_MODE: 'simulated' });
  console.log(`Checking Gmail ${g.address} (nothing is sent, moved or labelled)...`);
  const t = createGmailTransport(g);
  const box = new GmailMailbox(g, t, new SimulatedMailbox(c.mailboxDir, c.samplesDir, 'none'));
  const found = await t.searchInbox(box.query());
  console.log(`IMAP login OK. ${found.length} inbox message(s) match what JARVIS reads: ${box.query()}`);
  const smtp = nodemailer.createTransport({ host: g.smtpHost, port: 465, secure: true, auth: { user: g.address, pass: g.appPassword } });
  await smtp.verify();
  smtp.close();
  console.log('SMTP login OK (no message sent).');
  console.log(`Sending setting JARVIS_GMAIL_SEND=${g.send}${g.send === 'test' ? ` (only to ${g.testTo})` : g.send === 'live' ? ` (only to ${g.allowlist.join(', ')})` : ' (approved messages stay simulated)'}.`);
  await t.close();
  process.exit(0);
} catch (e: any) {
  const auth = /auth|credentials|535|AUTHENTICATIONFAILED|Invalid login/i.test(`${e?.message} ${e?.response ?? ''} ${e?.responseText ?? ''}`);
  console.error(`Gmail check failed: ${e?.message ?? e}`);
  if (auth) console.error('Google refused the login. Check JARVIS_GMAIL_ADDRESS and that JARVIS_GMAIL_APP_PASSWORD is an app password (2-Step Verification must be on). See app/SETUP-WINDOWS.md, section 5f.');
  process.exit(1);
}
