// Parse one okidoki "Новое сообщение" notification mail (HTML body) into a row.
// Pure functions, no I/O: tested in messages-parse.test.ts.

export type Message = {
  user: string;
  text: string;
  itemId: string | null;
  title: string | null;
  price: string | null;
  replyUrl: string | null;
};

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", euro: '€' };

export function decode(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

function plain(html: string): string {
  return decode(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ''))
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
    .trim()
    .replace(/^Новое сообщение\s*/, '') // older template wraps the heading into the grey block
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Returns null when the mail is not a buyer message (renewal notice, promo, ...). */
export function parseMessageMail(html: string): Message | null {
  const body = /class="okgreybg"[^>]*>([\s\S]*?)<\/div>/.exec(html);
  if (!body) return null;
  const user = /Пользователь<\/span>\s*<p[^>]*>([\s\S]*?)(?:<br|<\/p>)/.exec(html);
  const itemUrl = /href="(https:\/\/www\.okidoki\.ee\/[a-z]{2}\/item\/[^"]*?\/(\d+)\/)/.exec(html);
  const title = /<p[^>]*><a href="[^"]*\/item\/[^"]*"><b>([\s\S]*?)<\/b>/.exec(html);
  const price = /<p[^>]*><b>([^<]*€[^<]*)<\/b><\/p>/.exec(html);
  const reply = /href="(https:\/\/www\.okidoki\.ee\/[^"]*\/messages\/compose\/[^"?]*\/\?reply=\d+)/.exec(html);
  return {
    user: user ? plain(user[1]) : '?',
    text: plain(body[1]),
    itemId: itemUrl ? itemUrl[2] : null,
    title: title ? plain(title[1]) : null,
    price: price ? plain(price[1]) : null,
    replyUrl: reply ? decode(reply[1]) : null,
  };
}
