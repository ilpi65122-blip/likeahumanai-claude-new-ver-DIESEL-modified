// The simulated mailbox page at http://localhost:3100. Clearly a simulation: nothing is sent or received.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import type { JarvisConfig, FailureMode } from './config.js';
import type { createWorker } from './worker.js';

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

const SAMPLES: Record<string, string> = {
  'a-leon-specification': '(a) Leon Hart sends the DGT-2027-027 specification sheet',
  'b-unknown-sender': '(b) An unknown sender with an attachment',
  'c-no-case-id': '(c) Leon Hart, no case ID in the email',
  'd-unreadable-attachment': '(d) Leon Hart, attachment is not a readable PDF',
};

async function body(req: IncomingMessage): Promise<URLSearchParams> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) { size += (c as Buffer).length; if (size > 100_000) break; chunks.push(c as Buffer); }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

const STYLE = `<style>
:root{--navy:#0d2233;--teal:#0f5c63;--ivory:#f7f3ea;--copper:#b0643a;--line:#d9d2c3}
*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,Segoe UI,Arial,sans-serif;background:var(--ivory);color:var(--navy)}
header{background:var(--navy);color:#fff;padding:14px 16px}header b{letter-spacing:.06em}main{max-width:1100px;margin:0 auto;padding:16px}
.sim{display:inline-block;background:var(--copper);color:#fff;border-radius:4px;padding:1px 8px;font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase}
.live{display:inline-block;background:var(--teal);color:#fff;border-radius:4px;padding:1px 8px;font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase}
.banner{border:2px dashed var(--copper);background:#fff;padding:12px 14px;border-radius:8px;margin:12px 0}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px}.card{background:#fff;border:1px solid var(--line);border-radius:8px;padding:14px;min-width:0}
h1{font-size:24px;margin:6px 0}h2{font-size:17px;margin:0 0 8px}
.small{font-size:13px;color:#4b5b66}.ok{color:var(--teal);font-weight:600}.bad{color:var(--copper);font-weight:600}ul{padding-left:18px;margin:6px 0}li{overflow-wrap:anywhere}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f3efe6;padding:8px;border-radius:6px;font-size:12px;max-height:260px;overflow:auto}
</style>`;

/** The page when JARVIS uses the real Gmail mailbox: what it reads, what it may send, and what happened. No forms. */
function renderGmail(config: JarvisConfig, worker: ReturnType<typeof createWorker>) {
  const g = worker.gmail!, s = g.settings(), st = worker.state;
  const sendText = s.send === 'off'
    ? 'Off. Approved messages are written to the simulated sent folder; nothing leaves Gmail.'
    : s.send === 'test'
      ? `Test. Every approved message goes only to ${s.testTo}, with the intended recipient in the subject. Nobody else receives anything.`
      : `Live. Approved messages go to their real recipient, but only to: ${s.allowlist.join(', ')}. Anyone else is blocked and shown as a failure.`;
  const received = g.list('received'), aside = g.list('set-aside'), sent = g.list('sent');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>JARVIS · Gmail ${esc(s.address)}</title>${STYLE}</head><body>
<header><b>JARVIS · VPS 2</b> · Diesel Global Trading 2027</header>
<main>
<h1>Real mailbox: ${esc(s.address)}</h1>
<div class="banner"><span class="live">Live Gmail</span> JARVIS reads real email from this Gmail account. A person still approves every outgoing message on the platform.
<ul><li><b>Reads:</b> inbox messages matching <code>${esc(g.query())}</code>, checked every ${Math.round(s.pollMs / 1000)} seconds. It only adds the Gmail label JARVIS-processed; it deletes and moves nothing.</li>
<li><b>Sending:</b> ${esc(sendText)}</li></ul></div>
<p class="small">Platform: ${esc(config.platformUrl)} · ${st.platformOnline ? '<span class="ok">connected</span>' : '<span class="bad">not reachable</span>'}
 · Gmail: ${st.mailboxError ? `<span class="bad">problem: ${esc(st.mailboxError)}</span>` : '<span class="ok">ok</span>'}
 · last pass ${esc(st.lastTick?.toISOString() ?? 'not yet')} · events handled since start: ${st.handled}</p>
<div class="grid">
<section class="card"><h2>Handed to the platform (${received.length})</h2>${received.length ? `<ul>${received.map((r) => `<li>${esc(r.from)} · “${esc(r.subject)}” · ${r.attachments} attachment(s) · ${esc(r.at)}</li>`).join('')}</ul>` : '<p class="small">None yet.</p>'}
${aside.length ? `<h2 style="margin-top:12px">Set aside</h2><ul>${aside.map((r) => `<li>${esc(r.subject)} · ${esc(r.reason)}</li>`).join('')}</ul>` : ''}</section>
<section class="card"><h2>Sent through Gmail (${sent.length})</h2>${sent.length ? sent.map((r) => `<p class="small"><b>To ${esc(r.to)}</b>${r.intendedTo !== r.to ? ` (meant for ${esc(r.intendedTo)})` : ''} · ${esc(r.at)}<br>${esc(r.subject)}</p>`).join('') : '<p class="small">Nothing yet.</p>'}</section>
<section class="card"><h2>JARVIS log</h2><pre>${esc(st.log.slice(0, 60).join('\n')) || 'Nothing yet.'}</pre></section>
</div></main></body></html>`;
}

export function startPage(config: JarvisConfig, worker: ReturnType<typeof createWorker>) {
  const { mailbox, state } = worker;
  const render = (notice = '') => {
    if (worker.gmail) return renderGmail(config, worker);
    const pending = mailbox.pending();
    const processed = mailbox.listProcessed();
    const rejected = mailbox.listRejected();
    const sent = mailbox.listSent().slice(0, 30);
    const mode = mailbox.failureMode();
    const pdfs = readdirSync(config.samplesDir).filter((f) => f.endsWith('.pdf'));
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>JARVIS · simulated mailbox</title>
<style>
:root{--navy:#0d2233;--teal:#0f5c63;--ivory:#f7f3ea;--copper:#b0643a;--line:#d9d2c3}
*{box-sizing:border-box}body{margin:0;font:15px/1.5 system-ui,Segoe UI,Arial,sans-serif;background:var(--ivory);color:var(--navy)}
header{background:var(--navy);color:#fff;padding:14px 16px}header b{letter-spacing:.06em}main{max-width:1100px;margin:0 auto;padding:16px}
.sim{display:inline-block;background:var(--copper);color:#fff;border-radius:4px;padding:1px 8px;font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase}
.banner{border:2px dashed var(--copper);background:#fff;padding:12px 14px;border-radius:8px;margin:12px 0}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:14px}.card{background:#fff;border:1px solid var(--line);border-radius:8px;padding:14px;min-width:0}
h1{font-size:24px;margin:6px 0}h2{font-size:17px;margin:0 0 8px}button{background:var(--teal);color:#fff;border:0;border-radius:6px;padding:8px 12px;font-weight:600;cursor:pointer;margin:3px 0}
input,select,textarea{width:100%;padding:7px;border:1px solid var(--line);border-radius:6px;font:inherit}label{display:block;font-weight:600;margin-top:8px}
.small{font-size:13px;color:#4b5b66}.ok{color:var(--teal);font-weight:600}.bad{color:var(--copper);font-weight:600}ul{padding-left:18px;margin:6px 0}li{overflow-wrap:anywhere}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f3efe6;padding:8px;border-radius:6px;font-size:12px;max-height:260px;overflow:auto}.notice{background:#e5f1ef;border-left:4px solid var(--teal);padding:8px 12px;margin:10px 0}
</style></head><body>
<header><b>JARVIS · VPS 2</b> · Diesel Global Trading 2027 · pilot with fictional data</header>
<main>
<h1>Simulated mailbox — nothing is sent or received</h1>
<div class="banner"><span class="sim">Simulated</span> This page stands in for a real mailbox. Emails dropped here are fictional; outgoing notifications are written to a local folder
(<code>${esc(path.relative(config.samplesDir + '/..', mailbox.sent))}</code>), never to a real address. Live messaging is off until the owner authorizes it.</div>
${notice ? `<div class="notice" role="status">${esc(notice)}</div>` : ''}
<p class="small">Platform: ${esc(config.platformUrl)} · ${state.platformOnline ? '<span class="ok">connected</span>' : '<span class="bad">not reachable</span>'}
 · last pass ${esc(state.lastTick?.toISOString() ?? 'not yet')} · events handled since start: ${state.handled}${state.lastError ? ` · last error: ${esc(state.lastError)}` : ''}</p>
<div class="grid">
<section class="card"><h2>Drop a sample email</h2><p class="small">Fictional samples from <code>app/samples/emails/</code>. Each has a fixed message ID: dropping it twice gives one email.</p>
${Object.entries(SAMPLES).map(([k, v]) => `<form method="post" action="/drop"><input type="hidden" name="sample" value="${k}"><button type="submit">${esc(v)}</button></form>`).join('')}
</section>
<section class="card"><h2>Write an email</h2><form method="post" action="/compose">
<label for="from">From</label><input id="from" name="from" value="leon.hart@northquay.example" required>
<label for="subject">Subject</label><input id="subject" name="subject" value="DGT-2027-027 " required>
<label for="text">Text</label><textarea id="text" name="body" rows="3">Fictional test email.</textarea>
<label for="att">Attach a sample file</label><select id="att" name="attach"><option value="">No attachment</option>${pdfs.map((p) => `<option>${esc(p)}</option>`).join('')}</select>
<button type="submit">Put in the inbox</button></form></section>
<section class="card"><h2>Outgoing failure switch</h2><p class="small">For the retry demo. Now: <b>${esc(mode)}</b></p>
<form method="post" action="/mode">${(['none', 'timeout_after_send', 'refuse'] as FailureMode[]).map((m) => `<label style="font-weight:400"><input type="radio" name="mode" value="${m}" ${m === mode ? 'checked' : ''} style="width:auto"> ${m === 'none' ? 'Normal' : m === 'timeout_after_send' ? 'Time out after accepting (tests the receipt check)' : 'Refuse every message (tests retries and failures)'}</label>`).join('')}
<button type="submit">Save</button></form></section>
</div>
<div class="grid" style="margin-top:14px">
<section class="card"><h2>Inbox (${pending.length} waiting)</h2>${pending.length ? `<ul>${pending.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : '<p class="small">Empty. JARVIS hands each email to the platform within a few seconds.</p>'}
<h2 style="margin-top:12px">Handed to the platform</h2>${processed.length ? `<ul>${processed.map((e) => `<li>${esc(e.from)} · “${esc(e.subject)}” · ${e.attachments.length} attachment(s)</li>`).join('')}</ul>` : '<p class="small">None yet.</p>'}
${rejected.length ? `<h2 style="margin-top:12px">Set aside (not a usable email)</h2><ul>${rejected.map((r) => `<li>${esc(r.file)} · ${esc(r.reason)}</li>`).join('')}</ul>` : ''}</section>
<section class="card"><h2>Sent folder (${sent.length}) <span class="sim">Not really sent</span></h2>${sent.length ? sent.map((s) => `<p class="small"><b>To ${esc(s.to)}</b> · ${esc(s.acceptedAt)}<br>${esc(s.subject)}</p>`).join('') : '<p class="small">Nothing yet.</p>'}</section>
<section class="card"><h2>JARVIS log</h2><pre>${esc(state.log.slice(0, 60).join('\n')) || 'Nothing yet.'}</pre></section>
</div>
</main></body></html>`;
  };

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const send = (status: number, html: string) => {
      res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'" });
      res.end(html);
    };
    try {
      // This computer only: a page on another site that points its own name at 127.0.0.1 (DNS rebinding) is refused.
      if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(String(req.headers.host ?? ''))) return send(403, 'This page answers on localhost only.');
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/') return send(200, render(url.searchParams.get('n') ?? ''));
      if (req.method === 'GET' && url.pathname === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: true, platformOnline: state.platformOnline, simulated: !worker.gmail, mailMode: worker.provider.mode() })); }
      if (req.method === 'POST' && worker.gmail) return send(404, 'The sample and failure buttons exist only with the simulated mailbox.');
      if (req.method === 'POST') {
        const origin = req.headers.origin;
        if (origin && new URL(origin).host !== req.headers.host) return send(403, 'Cross-site request refused.');
        const f = await body(req);
        let n = '';
        if (url.pathname === '/drop') { const e = mailbox.dropSample(f.get('sample') ?? ''); n = `Sample email from ${e.from} is in the inbox.`; }
        else if (url.pathname === '/compose') { mailbox.compose({ from: f.get('from') ?? '', subject: f.get('subject') ?? '', body: f.get('body') ?? '', attachSample: f.get('attach') || undefined }); n = 'Email is in the inbox.'; }
        else if (url.pathname === '/mode') { const m = f.get('mode') as FailureMode; if (['none', 'timeout_after_send', 'refuse'].includes(m)) mailbox.setFailureMode(m); n = `Outgoing failure switch: ${m}.`; }
        else return send(404, 'Not found');
        res.writeHead(303, { location: `/?n=${encodeURIComponent(n)}` });
        return res.end();
      }
      return send(404, 'Not found');
    } catch (e) {
      return send(400, `<p>${esc((e as Error).message)}</p><p><a href="/">Back</a></p>`);
    }
  });
  server.listen(config.port, config.host);
  return server;
}
