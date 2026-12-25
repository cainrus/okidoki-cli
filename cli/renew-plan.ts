// Pure parts of `renew.ts`: page recognition, target choice, days-left parsing.

export type PageKind = 'items' | 'cloudflare' | 'blocked' | 'other';

/** What the cabinet tab is showing, judged by its title (RU and ET UI). */
export function classifyPage(title: string): PageKind {
  if (/Мои объявления|Minu kuulutused/i.test(title)) return 'items';
  if (/Attention Required/i.test(title)) return 'blocked';
  if (/Один момент|Just a moment|Hetkeks/i.test(title)) return 'cloudflare';
  return 'other';
}

/** Which expired listings to renew: `--all`, or ids that are expired right now. */
export function pickTargets(expired: string[], args: string[]): { ids: string[]; dry: boolean } {
  const dry = args.includes('--dry');
  const named = args.filter((a) => !a.startsWith('--'));
  if (args.includes('--all')) return { ids: [...expired], dry };
  if (named.length === 0) throw new Error('give item ids or --all');
  const missing = named.filter((id) => !expired.includes(id));
  if (missing.length) throw new Error(`not expired: ${missing.join(' ')}`);
  return { ids: named, dry };
}

/** "Осталось 30 дней" / "Jäänud 30 päeva" on a listing card; null when it shows none. */
export function daysLeft(cardText: string): number | null {
  const m = /(?:Осталось|Jäänud)\s+(\d+)\s+(?:д|p)/i.exec(cardText);
  return m ? Number(m[1]) : null;
}
