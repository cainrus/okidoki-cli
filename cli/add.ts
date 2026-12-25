// okidoki add — publish a new listing from a JSON spec, then set its Russian texts.
//
//   node cli/add.ts <listing.json> [--dry]
//   node cli/add.ts ru <itemId> <listing.json>
//   node cli/add.ts edit <itemId> <listing.json>   (+ ET title, ET text, price; photos — photos.ts replace)
//   node cli/add.ts price <itemId> <eur>          (price only, texts untouched)
//   node cli/add.ts note <itemId> <ru> <et>       (one line on top of both descriptions)
//
// Spec fields: see `Listing` in add-plan.ts. Photos: every image in `photos_dir`
// (relative to the spec), name order, first = main; metadata is stripped first.
//
// The add flow (see docs/okidoki-form.md): page 1 = title,
// category, condition, price, ET text, photos; then "Продажа" (deposit sale ->
// off), "promote" (DEFAULT IS A PAID "Мини" 7,90 € -> we pick #promote_0 "Обычное"),
// "Срочно 3 €" (-> unchecked), then /added/?item=<id>. The add form has no Russian
// fields, so `ru` fills #title_ru / desc_ru on the edit page (the site's own
// auto-translation is wrong too often).
//
// --dry fills page 1 without photos and stops: nothing is submitted.
// Exit codes: 0 done, 1 error, 2 a person is needed (Cloudflare, login), 3 paid option
// could not be switched off — nothing was submitted past that page.

import { readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { toHtml, validate, type Listing } from './add-plan.ts';
import { BLOCKED_HINT, closeTab, openTab, sleep, waitFor, type Cdp } from './cdp.ts';
import { stripPhotos } from './strip.ts';

function die(msg: string, code = 1): never {
  console.error(`okidoki add: ${msg}`);
  process.exit(code);
}

function loadSpec(path: string): { spec: Listing; dir: string } {
  let spec: Listing;
  try {
    spec = JSON.parse(readFileSync(path, 'utf8')) as Listing;
  } catch (e) {
    die(`cannot read ${path}: ${(e as Error).message}`);
  }
  const errors = validate(spec);
  if (errors.length) die(`bad spec ${path}:\n  ${errors.join('\n  ')}`);
  return { spec, dir: dirname(resolve(path)) };
}

async function gate(cdp: Cdp, ready: string, what: string): Promise<void> {
  const state = await waitFor(
    () =>
      cdp.eval<string>(`(() => {
        if (document.readyState !== 'complete') return '';
        if (/Attention Required/i.test(document.title)) return 'blocked';
        if (/Just a moment|Один момент|challenges\\.cloudflare/i.test(document.title + document.body.innerHTML.slice(0, 3000)) && !document.querySelector(${JSON.stringify(ready)})) return 'cloudflare';
        if (location.pathname.includes('/login')) return 'login';
        return document.querySelector(${JSON.stringify(ready)}) ? 'ok' : '';
      })()`),
    what,
  );
  if (state === 'blocked') die(BLOCKED_HINT, 2);
  if (state === 'cloudflare') die('Cloudflare check is showing — push the box in the browser tab, run again.', 2);
  if (state === 'login') die('not logged in — sign in to okidoki in the browser tab, run again.', 2);
}

const setEditor = (cdp: Cdp, holder: string, html: string) =>
  cdp.eval<boolean>(`(() => {
    const el = document.querySelector(${JSON.stringify(holder + ' .ck-editor__editable')});
    if (!el || !el.ckeditorInstance) return false;
    el.ckeditorInstance.setData(${JSON.stringify(html)});
    return true;
  })()`);

const setValue = (cdp: Cdp, sel: string, value: string) =>
  cdp.eval<boolean>(`(() => {
    const el = document.querySelector(${JSON.stringify(sel)});
    if (!el) return false;
    el.value = ${JSON.stringify(value)};
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);

/**
 * A real mouse click on the first visible submit button whose text matches.
 * The promote page ignores `button.click()` from script: it wants a
 * trusted event, so the click goes through Input.dispatchMouseEvent.
 */
async function clickButton(cdp: Cdp, text: RegExp): Promise<boolean> {
  const box = await cdp.eval<{ x: number; y: number } | null>(`(() => {
    const b = [...document.querySelectorAll('button[type=submit], input[type=submit]')].find(b => b.offsetParent && ${text}.test(b.textContent || b.value));
    if (!b) return null;
    b.scrollIntoView({ block: 'center' });
    const r = b.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  if (!box) return false;
  await sleep(300);
  for (const type of ['mousePressed', 'mouseReleased']) {
    await cdp.send('Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', clickCount: 1 });
  }
  return true;
}

const click = (cdp: Cdp, sel: string) =>
  cdp.eval<boolean>(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true; })()`);

async function pickCategory(cdp: Cdp, path: number[]): Promise<void> {
  await click(cdp, '#btn_select_category');
  await sleep(1500);
  for (const id of path) {
    const sel = `.categories span[data-id="${id}"]`;
    // The list is in the DOM before it is shown; a click on a hidden item is lost.
    await waitFor(() => cdp.eval<boolean>(`[...document.querySelectorAll(${JSON.stringify(sel)})].some(e => e.offsetParent)`), `category ${id}`, 15_000);
    await cdp.eval(`[...document.querySelectorAll(${JSON.stringify(sel)})].find(e => e.offsetParent).click()`);
    await sleep(1500);
  }
  const got = await cdp.eval<string>(`document.querySelector('#category_id')?.value ?? ''`);
  if (got !== String(path.at(-1))) die(`category is ${got || '(none)'}, wanted ${path.at(-1)}`);
}

async function fillPage1(cdp: Cdp, spec: Listing): Promise<void> {
  await gate(cdp, '#title_ee', 'the add form');
  if (!(await setValue(cdp, '#title_ee', spec.title_et))) die('no #title_ee');
  await pickCategory(cdp, spec.category);
  await waitFor(() => cdp.eval<boolean>(`!!document.querySelector('input[name=price]')`), 'price field', 10_000);
  await click(cdp, spec.condition === 'new' ? '#fcond1' : '#fcond2');
  await setValue(cdp, 'input[name=price]', String(spec.price));
  await cdp.eval(`(() => { const b = document.querySelector('#fbestoffer'); if (b && !b.checked) b.click(); const a = document.querySelector('#autorenew'); if (a && !a.checked) a.click(); const d = document.querySelector('#fdelivery2'); if (d && !d.checked) d.click(); })()`);
  if (!(await setEditor(cdp, '#desc_ee', toHtml(spec.desc_et)))) die('ET description editor not found');
}

async function uploadPhotos(cdp: Cdp, files: string[]): Promise<void> {
  const { root } = await cdp.send('DOM.getDocument', { depth: 1 });
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' });
  if (!nodeId) die('file input not found');
  await cdp.send('DOM.setFileInputFiles', { nodeId, files });
  await waitFor(
    async () => {
      const n = await cdp.eval<number>(`document.querySelectorAll('li.uploaded-photo[id^="photo_"]').length`);
      const busy = await cdp.eval<boolean>(`!!document.querySelector('li.uploaded-photo:not([id^="photo_"]), .uploading')`);
      return n >= files.length && !busy;
    },
    `${files.length} photo(s) to upload`,
    180_000,
  );
}

/** url + the visible form fields: changes when the page OR its in-page stage does. */
const stageOf = (cdp: Cdp) =>
  cdp.eval<string>(`document.readyState !== 'complete' ? '' : location.pathname + location.search + ' | ' +
    [...document.querySelectorAll('input, select')].filter(e => e.offsetParent && e.id).map(e => e.id).join(',')`);

/** Walk the pages after page 1, switching paid options off, until /added/. */
async function submitAll(cdp: Cdp): Promise<string> {
  for (let step = 0; step < 8; step++) {
    const page = await cdp.eval<string>(`location.pathname + location.search`);
    const m = page.match(/\/added\/\?(?:.*&)?item=(\d+)/); // /added/?draft=N&item=N
    if (m) return m[1];
    // Paid options: promote -> "Обычное", urgent sticker -> off.
    await cdp.eval(`(() => {
      const p0 = document.querySelector('#promote_0'); if (p0 && !p0.checked) p0.click();
      const u = document.querySelector('#premium_urgent'); if (u && u.checked) u.click();
      const d = document.querySelector('#fdelivery2'); if (d && !d.checked) d.click();
    })()`);
    await sleep(500);
    const paid = await cdp.eval<string>(`[...document.querySelectorAll('input:checked')]
      .filter(i => /^(promote|premium)/.test(i.name || i.id) && i.id !== 'promote_0')
      .map(i => i.id || i.name).join(',')`);
    if (paid) die(`a paid option is still checked on ${page}: ${paid} — stopped before submitting`, 3);
    const err = await cdp.eval<string>(`[...document.querySelectorAll('.error, .form-error, .alert-danger')].filter(e => e.offsetParent && e.textContent.trim()).map(e => e.textContent.trim()).join(' | ')`);
    if (err) die(`form says: ${err} (on ${page})`);
    // The promote page has two stages under ONE url (packs, then the "Срочно"
    // sticker), so "moved on" = the url OR the set of visible fields changed.
    const before = await stageOf(cdp);
    const moved = () =>
      waitFor(async () => {
        const now = await stageOf(cdp);
        return now !== '' && now !== before;
      }, 'the next stage', 12_000).then(() => true, () => false);
    console.log(`  step ${step + 1}: ${page} -> Продолжить`);
    const js = await cdp.eval<boolean>(`(() => {
      const b = [...document.querySelectorAll('button[type=submit], input[type=submit]')].find(b => b.offsetParent && /Продолжить|Jätka|Опубликовать/.test(b.textContent || b.value));
      if (!b) return false; b.click(); return true;
    })()`);
    if (!js) die(`no "Продолжить" button on ${page}`);
    if (!(await moved())) {
      // Fallback: a trusted mouse click, in case the page wants one.
      await clickButton(cdp, /Продолжить|Jätka|Опубликовать/);
      if (!(await moved())) die(`page did not change after "Продолжить" on ${page} — check the tab`);
    }
    await sleep(2500);
  }
  die('too many steps without reaching /added/');
}

/** Edit page: RU texts always; with `full`, also ET title, ET text and price. */
async function setRussian(item: string, spec: Listing, full = false): Promise<void> {
  const { cdp, targetId } = await openTab(`https://www.okidoki.ee/ru/my/items/edit/?item=${item}`);
  let ok = false;
  try {
    await gate(cdp, '#title_ru', 'the edit page');
    if (full) {
      if (!(await setValue(cdp, '#title_ee', spec.title_et))) die('no #title_ee on the edit page');
      if (!(await setValue(cdp, 'input[name=price]', String(spec.price)))) die('no price field on the edit page');
      if (!(await setEditor(cdp, '#desc_ee', toHtml(spec.desc_et)))) die('ET description editor not found');
    }
    await setValue(cdp, '#title_ru', spec.title_ru);
    if (!(await setEditor(cdp, '#desc_ru', toHtml(spec.desc_ru)))) die('RU description editor not found');
    // The site auto-translates ET -> RU on add; the ET text stays ours.
    await sleep(500);
    const before = await cdp.eval<string>('location.href');
    if (!(await clickButton(cdp, /Сохранить|Salvesta|Продолжить/))) die('no save button on the edit page');
    await waitFor(async () => (await cdp.eval<string>('location.href')) !== before, 'save to finish', 30_000).catch(async () => {
      const err = await cdp.eval<string>(`[...document.querySelectorAll('.error, .form-error, .alert-danger, .msg')].filter(e => e.offsetParent && e.textContent.trim()).map(e => e.textContent.trim()).join(' | ')`);
      die(`edit page did not save: ${err || '(no message)'}`);
    });
    console.log(`${full ? 'title, price, ET+RU texts' : 'ru texts'} saved: ${item}`);
    ok = true;
  } finally {
    cdp.close();
    if (ok) await closeTab(targetId);
  }
}

async function cmdAdd(path: string, dry: boolean): Promise<void> {
  const { spec, dir } = loadSpec(path);
  const files = dry ? [] : await stripPhotos(join(dir, spec.photos_dir)).catch((e) => die(e.message));
  const { cdp, targetId } = await openTab('https://www.okidoki.ee/ru/my/items/add/');
  let ok = false;
  try {
    await fillPage1(cdp, spec);
    if (dry) {
      console.log('dry run: page 1 filled (no photos), nothing submitted; tab closed');
      ok = true;
      return;
    }
    await uploadPhotos(cdp, files);
    console.log(`  uploaded ${files.length} photo(s)`);
    const item = await submitAll(cdp);
    console.log(`added: ${item}  https://www.okidoki.ee/ru/item/${item}/`);
    ok = true;
    cdp.close();
    await closeTab(targetId);
    await sleep(3000);
    await setRussian(item, spec);
  } finally {
    if (files[0]) rmSync(join(files[0], '..'), { recursive: true, force: true });
    if (!ok) cdp.close();
    else if (dry) {
      cdp.close();
      await closeTab(targetId);
    }
  }
}

/** Edit page: the price field only; texts and photos stay as they are on the site. */
async function setPrice(item: string, price: number): Promise<void> {
  if (!Number.isInteger(price) || price <= 0) die(`bad price: ${price}`);
  const { cdp, targetId } = await openTab(`https://www.okidoki.ee/ru/my/items/edit/?item=${item}`);
  let ok = false;
  try {
    await gate(cdp, 'input[name=price]', 'the edit page');
    const old = await cdp.eval<string>(`document.querySelector('input[name=price]').value`);
    if (!(await setValue(cdp, 'input[name=price]', String(price)))) die('no price field on the edit page');
    await sleep(500);
    const before = await cdp.eval<string>('location.href');
    if (!(await clickButton(cdp, /Сохранить|Salvesta|Продолжить/))) die('no save button on the edit page');
    await waitFor(async () => (await cdp.eval<string>('location.href')) !== before, 'save to finish', 30_000).catch(async () => {
      const err = await cdp.eval<string>(`[...document.querySelectorAll('.error, .form-error, .alert-danger, .msg')].filter(e => e.offsetParent && e.textContent.trim()).map(e => e.textContent.trim()).join(' | ')`);
      die(`edit page did not save: ${err || '(no message)'}`);
    });
    console.log(`price saved: ${item} ${old} -> ${price}`);
    ok = true;
  } finally {
    cdp.close();
    if (ok) await closeTab(targetId);
  }
}

/** Edit page: put one line at the top of the RU and ET descriptions; the rest of the text stays. */
async function prependNote(item: string, ru: string, et: string): Promise<void> {
  const { cdp, targetId } = await openTab(`https://www.okidoki.ee/ru/my/items/edit/?item=${item}`);
  let ok = false;
  try {
    await gate(cdp, '#title_ru', 'the edit page');
    for (const [holder, line] of [['#desc_ru', ru], ['#desc_ee', et]] as const) {
      const res = await cdp.eval<string>(`(() => {
        const el = document.querySelector(${JSON.stringify(holder + ' .ck-editor__editable')});
        if (!el || !el.ckeditorInstance) return 'no-editor';
        const ed = el.ckeditorInstance;
        const data = ed.getData();
        if (data.includes(${JSON.stringify(line)})) return 'present';
        ed.setData('<p>' + ${JSON.stringify(line)} + '</p>' + data);
        return 'added';
      })()`);
      if (res === 'no-editor') die(`${holder} editor not found`);
      console.log(`${holder}: ${res}`);
    }
    await sleep(500);
    const before = await cdp.eval<string>('location.href');
    if (!(await clickButton(cdp, /Сохранить|Salvesta|Продолжить/))) die('no save button on the edit page');
    await waitFor(async () => (await cdp.eval<string>('location.href')) !== before, 'save to finish', 30_000).catch(async () => {
      const err = await cdp.eval<string>(`[...document.querySelectorAll('.error, .form-error, .alert-danger, .msg')].filter(e => e.offsetParent && e.textContent.trim()).map(e => e.textContent.trim()).join(' | ')`);
      die(`edit page did not save: ${err || '(no message)'}`);
    });
    console.log(`note saved: ${item}`);
    ok = true;
  } finally {
    cdp.close();
    if (ok) await closeTab(targetId);
  }
}

const args = process.argv.slice(2);
if ((args[0] === 'ru' || args[0] === 'edit') && args[1] && args[2]) await setRussian(args[1], loadSpec(args[2]).spec, args[0] === 'edit');
else if (args[0] === 'price' && args[1] && args[2]) await setPrice(args[1], Number(args[2]));
else if (args[0] === 'note' && args[1] && args[2] && args[3]) await prependNote(args[1], args[2], args[3]);
else if (args[0] && args[0].endsWith('.json')) await cmdAdd(args[0], args.includes('--dry'));
else die('usage: add.ts <listing.json> [--dry] | add.ts ru|edit <itemId> <listing.json> | add.ts price <itemId> <eur> | add.ts note <itemId> <ru> <et>');
process.exit(0);
