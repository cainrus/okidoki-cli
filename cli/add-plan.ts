// Pure part of `add.ts`: validate a listing spec and turn plain text into the
// HTML the okidoki editor (CKEditor) accepts. No browser here, so it is tested.

export type Listing = {
  category: number[]; // path of category ids, e.g. [23, 361223] = Развлечения и хобби › Настольные игры
  condition: 'new' | 'used';
  price: number;
  title_et: string;
  title_ru: string;
  desc_et: string;
  desc_ru: string;
  photos_dir: string; // relative to the spec file; files go in name order, first = main
};

export const TITLE_MAX = 60;

export function validate(spec: Listing): string[] {
  const errors: string[] = [];
  if (!Array.isArray(spec.category) || spec.category.length === 0) errors.push('category: give the id path');
  if (spec.condition !== 'new' && spec.condition !== 'used') errors.push('condition: new | used');
  if (!(Number.isFinite(spec.price) && spec.price > 0)) errors.push('price: positive number');
  for (const k of ['title_et', 'title_ru', 'desc_et', 'desc_ru', 'photos_dir'] as const) {
    if (typeof spec[k] !== 'string' || !spec[k].trim()) errors.push(`${k}: empty`);
  }
  for (const k of ['title_et', 'title_ru'] as const) {
    if ((spec[k] ?? '').length > TITLE_MAX) errors.push(`${k}: ${spec[k].length} chars > ${TITLE_MAX}`);
  }
  // The edit form rejects Cyrillic in the Estonian fields.
  for (const k of ['title_et', 'desc_et'] as const) {
    if (/[Ѐ-ӿ]/.test(spec[k] ?? '')) errors.push(`${k}: contains Cyrillic`);
  }
  return errors;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Lines starting with "• " or "- " become a bullet list; other lines become paragraphs. */
export function toHtml(text: string): string {
  const out: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) out.push(`<ul>${list.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`);
    list = [];
  };
  for (const raw of text.trim().split('\n')) {
    const line = raw.trim();
    const bullet = line.match(/^[•\-]\s+(.*)$/);
    if (bullet) {
      list.push(bullet[1]);
      continue;
    }
    flush();
    if (line) out.push(`<p>${esc(line)}</p>`);
  }
  flush();
  return out.join('');
}
