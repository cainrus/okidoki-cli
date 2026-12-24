// okidoki messages — buyer messages from the okidoki notification mails in Gmail.
//
//   node cli/messages.ts [--days N] [--item ID] [--json]
//
// Read-only, no browser: the notification mail carries the full text, the sender's
// name, the listing and the reply link, so this works without Chrome and
// without Cloudflare. OPTIONAL: needs the `gws` command-line
// tool, logged in to the Gmail that okidoki writes to.
//
// Limit: only messages okidoki mailed about. A reply of yours, or a message while the
// notification setting was off, is not here - the cabinet (/ru/my/messages/) is the
// full record. Listing price is the price at the moment of the mail.
//
// Exit codes: 0 done (also when there are none), 1 error, 2 gws failed (status unknown).

import { execFileSync } from 'node:child_process';
import { parseMessageMail, type Message } from './messages-parse.ts';

type Row = Message & { id: string; date: string };

function die(msg: string, code = 1): never {
  console.error(`okidoki messages: ${msg}`);
  process.exit(code);
}

function gws(resource: string[], params: object): any {
  let out: string;
  try {
    out = execFileSync('gws', ['gmail', 'users', ...resource, '--params', JSON.stringify(params)], {
      encoding: 'utf8',
      maxBuffer: 32 * 1024 * 1024,
      timeout: 60_000,
    });
  } catch (e) {
    die(`gws failed - status unknown: ${(e as Error).message.split('\n')[0]}`, 2);
  }
  // gws prints "Using keyring backend: ..." before the JSON.
  return JSON.parse(out.slice(out.indexOf('{')));
}

function bodyHtml(part: any): string {
  let html = '';
  if (part.body?.data && part.mimeType === 'text/html') html += Buffer.from(part.body.data, 'base64url').toString();
  for (const p of part.parts ?? []) html += bodyHtml(p);
  return html;
}

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(n);
const opt = (n: string) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined);
const days = Number(opt('--days') ?? 14);
const item = opt('--item');
if (!Number.isFinite(days) || days <= 0) die('--days needs a positive number');

const list = gws(['messages', 'list'], {
  userId: 'me',
  q: `from:no-reply@okidoki.ee newer_than:${Math.ceil(days)}d`,
  maxResults: 100,
});
const rows: Row[] = [];
for (const { id } of list.messages ?? []) {
  const m = gws(['messages', 'get'], { userId: 'me', id, format: 'full' });
  const parsed = parseMessageMail(bodyHtml(m.payload));
  if (!parsed) continue;
  rows.push({ ...parsed, id, date: new Date(Number(m.internalDate)).toISOString() });
}
rows.sort((a, b) => a.date.localeCompare(b.date));
const shown = item ? rows.filter((r) => r.itemId === item) : rows;

if (flag('--json')) {
  console.log(JSON.stringify(shown, null, 2));
} else if (shown.length === 0) {
  console.log(`no buyer messages in mail for ${days} days${item ? ` on ${item}` : ''}`);
} else {
  const tz = { timeZone: 'Europe/Tallinn', hour12: false } as const;
  for (const r of shown) {
    const d = new Date(r.date);
    const when = `${d.toLocaleDateString('sv-SE', tz)} ${d.toLocaleTimeString('sv-SE', tz).slice(0, 5)}`;
    console.log(`${when}  ${r.itemId ?? '?'}  ${r.title ?? ''}  ${r.price ?? ''}`);
    console.log(`  ${r.user}: ${r.text.replace(/\n+/g, ' / ')}`);
    if (r.replyUrl) console.log(`  reply: ${r.replyUrl}`);
  }
  console.log(`${shown.length} message(s), ${days} days; mail id of the newest: ${shown.at(-1)!.id}`);
}
