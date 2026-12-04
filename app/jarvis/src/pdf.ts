// The document agent's PDF reader. Rule-based and local: no outside AI service (milestone 4).
// Reads the text of simple PDFs (plain or Flate-compressed content streams, Tj / TJ / ' operators).
import { inflateSync } from 'node:zlib';

export interface PdfRead { isPdf: boolean; readable: boolean; text: string; problem?: string; }

function unescape(s: string): string {
  return s.replace(/\\([nrtbf()\\]|[0-7]{1,3})/g, (_m, c: string) => {
    if (/^[0-7]+$/.test(c)) return String.fromCharCode(parseInt(c, 8));
    return ({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' } as Record<string, string>)[c] ?? c;
  });
}

function textFromContent(content: string): string {
  const lines: string[] = [];
  const re = /\[((?:[^\]\\]|\\.)*)\]\s*TJ|\(((?:[^()\\]|\\.)*)\)\s*(?:Tj|')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content))) {
    if (m[1] !== undefined) {
      const parts = [...m[1].matchAll(/\(((?:[^()\\]|\\.)*)\)/g)].map((p) => unescape(p[1]));
      lines.push(parts.join(''));
    } else lines.push(unescape(m[2]));
  }
  return lines.join('\n');
}

export function readPdf(buf: Buffer): PdfRead {
  if (buf.subarray(0, 5).toString('latin1') !== '%PDF-') return { isPdf: false, readable: false, text: '', problem: 'not a PDF file' };
  const raw = buf.toString('latin1');
  if (/\/Encrypt\b/.test(raw)) return { isPdf: true, readable: false, text: '', problem: 'the PDF is encrypted' };
  if (!raw.includes('%%EOF')) return { isPdf: true, readable: false, text: '', problem: 'the PDF is incomplete' };
  const texts: string[] = [];
  const streamRe = /<<([\s\S]*?)>>\s*stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = streamRe.exec(raw))) {
    const start = m.index + m[0].length;
    const end = raw.indexOf('endstream', start);
    if (end < 0) break;
    let data = buf.subarray(start, end);
    if (/\/FlateDecode/.test(m[1])) {
      try { data = inflateSync(data); } catch { continue; }
    }
    const t = textFromContent(data.toString('latin1'));
    if (t.trim()) texts.push(t);
    streamRe.lastIndex = end;
  }
  const text = texts.join('\n').trim();
  return text ? { isPdf: true, readable: true, text } : { isPdf: true, readable: false, text: '', problem: 'no readable text in the PDF' };
}
