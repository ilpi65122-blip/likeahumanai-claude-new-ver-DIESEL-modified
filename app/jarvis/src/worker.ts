// The JARVIS orchestrator loop: heartbeat, simulated inbox, then committed events in order. An event is acknowledged
// only after it was handled; if JARVIS stops in between, the event comes again on restart and changes nothing twice.
import { PlatformApi, PlatformError } from './api.js';
import { handleEvent, processInbox, type Ctx } from './agents.js';
import { readToken, type JarvisConfig } from './config.js';
import { SimulatedMailbox, type MailProvider } from './provider.js';
import { createGmailTransport, GmailMailbox, type GmailTransport } from './gmail.js';

export const VERSION = 'milestone-4+gmail';

export interface WorkerState { lastTick: Date | null; lastError: string | null; mailboxError: string | null; platformOnline: boolean; handled: number; log: string[]; }

export function createWorker(config: JarvisConfig, deps: { gmailTransport?: GmailTransport } = {}) {
  const mailbox = new SimulatedMailbox(config.mailboxDir, config.samplesDir, config.failureMode);
  // The simulated folders stay the default. Gmail only when the owner set JARVIS_MAIL_MODE=gmail.
  const gmail = config.mailMode === 'gmail' && config.gmail
    ? new GmailMailbox(config.gmail, deps.gmailTransport ?? createGmailTransport(config.gmail), mailbox) : null;
  const provider: MailProvider = gmail ?? mailbox;
  const api = new PlatformApi(config.platformUrl, () => readToken(config));
  const state: WorkerState = { lastTick: null, lastError: null, mailboxError: null, platformOnline: false, handled: 0, log: [] };
  const log = (line: string) => {
    const l = `${new Date().toISOString()} ${line}`;
    state.log.unshift(l);
    state.log.length = Math.min(state.log.length, 200);
    console.log(l);
  };
  const ctx: Ctx = { api, mailbox: provider, config, log, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };

  /** One pass. Returns how much work it found (0 = idle). */
  async function tick(): Promise<number> {
    let work = 0;
    try {
      await api.heartbeat({ version: VERSION, provider: provider.describe(), failureMode: provider.failureMode(), mailMode: provider.mode() });
      if (!state.platformOnline) log(`Connected to the platform at ${config.platformUrl}.`);
      state.platformOnline = true;
      try {
        work += await processInbox(ctx);
        if (state.mailboxError) log('Mailbox reachable again.');
        state.mailboxError = null;
      } catch (e) {
        // A mailbox problem (Gmail down, wrong app password) must not stop case events: log it, go on, try again next pass.
        if (e instanceof PlatformError || provider.kind !== 'gmail') throw e;
        const msg = (e as Error).message;
        if (state.mailboxError !== msg) log(`Gmail mailbox problem, will try again: ${msg}`);
        state.mailboxError = msg;
      }
      for (;;) {
        const { events } = await api.events(50);
        if (!events.length) break;
        for (const ev of events) {
          const result = await handleEvent(ctx, ev);
          await api.ack(ev.id, result);
          state.handled++;
          work++;
        }
      }
      state.lastError = null;
    } catch (e) {
      const offline = e instanceof PlatformError && (e.code === 'offline' || e.code === 'no_token');
      if (offline && state.platformOnline) log(`Platform offline: ${(e as Error).message} JARVIS waits and tries again.`);
      if (!offline) log(`Error, will retry on the next pass: ${(e as Error).message}`);
      state.platformOnline = !offline && state.platformOnline;
      state.lastError = (e as Error).message;
      work = -1;
    }
    state.lastTick = new Date();
    return work;
  }

  let stopped = false;
  async function run() {
    log(gmail
      ? `JARVIS started with the REAL Gmail mailbox ${config.gmail!.address} (reads "${gmail.query()}"; sending: ${config.gmail!.send}).`
      : `JARVIS started (simulated mailbox at ${config.mailboxDir}; outbound failure mode: ${mailbox.failureMode()}).`);
    while (!stopped) {
      const work = await tick();
      if (config.exitWhenIdle && work === 0) { log('Idle: exiting (JARVIS_EXIT_WHEN_IDLE).'); return; }
      if (work <= 0) await ctx.sleep(config.pollMs);
    }
  }
  return { run, tick, stop: () => { stopped = true; }, close: async () => { await gmail?.close(); }, state, mailbox, gmail, provider, api };
}
