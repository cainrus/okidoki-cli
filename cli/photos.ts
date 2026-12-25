// okidoki photos — list, delete and replace the photos of YOUR listing.
//
//   node cli/photos.ts list    <itemId>
//   node cli/photos.ts delete  <itemId> <photoId>...
//   node cli/photos.ts replace <itemId> <dir> [--dry]
//
// Works through the logged-in Chrome from `chrome.ts` (OKIDOKI_CDP_PORT, default
// 9233). Photo upload and delete on okidoki apply AT ONCE, without the form's
// save button — so `replace` changes the live listing.
//
// `replace` strips ALL metadata (EXIF, GPS) from every file before upload and
// refuses to upload a file that still carries any. Files go in name order; the
// first one becomes the main photo.

import { existsSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { BLOCKED_HINT, closeTab, openTab, sleep, waitFor, type Cdp } from './cdp.ts';
import { photoIdsFromLiIds, planReplace } from './photo-plan.ts';
import { stripPhotos } from './strip.ts';

const editUrl = (item: string) => `https://www.okidoki.ee/ru/my/items/edit/?item=${item}`;

function die(msg: string, code = 1): never {
  console.error(`okidoki photos: ${msg}`);
  process.exit(code);
}

async function openEdit(item: string): Promise<{ cdp: Cdp; targetId: string }> {
  const tab = await openTab(editUrl(item));
  const state = await waitFor(
    () =>
      tab.cdp.eval<string>(`(() => {
        if (document.readyState !== 'complete') return '';
        if (/Attention Required/i.test(document.title)) return 'blocked';
        if (/challenges\\.cloudflare|Один момент|Just a moment/i.test(document.title + document.body.innerHTML.slice(0, 3000))
            && !document.querySelector('li.uploaded-photo, input[type=file]')) return 'cloudflare';
        if (location.pathname.includes('/login')) return 'login';
        if (document.querySelector('input[type=file]')) return 'ok';
        return '';
      })()`),
    'the edit page',
  );
  if (state === 'blocked') die(BLOCKED_HINT, 2);
  if (state !== 'ok') {
    const hint =
      state === 'cloudflare'
        ? 'Cloudflare check is showing — push the check box in the browser tab, then run again.'
        : 'not logged in — sign in to okidoki in the browser tab, then run again.';
    die(hint + ' The tab stays open.', 2);
  }
  return tab;
}

const listIds = (cdp: Cdp) =>
  cdp.eval<string[]>(`[...document.querySelectorAll('li.uploaded-photo')].map(l => l.id)`).then(photoIdsFromLiIds);

async function deletePhotos(cdp: Cdp, ids: string[]): Promise<void> {
  for (const id of ids) {
    const found = await cdp.eval<boolean>(`(() => {
      const li = document.getElementById('photo_${id}');
      if (!li) return false;
      li.querySelector('.delete').click();
      return true;
    })()`);
    if (!found) die(`photo ${id} is not on the page`);
    await waitFor(async () => !(await listIds(cdp)).includes(id), `photo ${id} to disappear`);
    console.log(`  deleted ${id}`);
    await sleep(800); // gentle pace: one request at a time
  }
}

async function upload(cdp: Cdp, files: string[]): Promise<void> {
  const { root } = await cdp.send('DOM.getDocument', { depth: 1 });
  const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: 'input[type=file]' });
  if (!nodeId) die('file input not found on the edit page');
  await cdp.send('DOM.setFileInputFiles', { nodeId, files });
}

async function cmdList(item: string) {
  const { cdp, targetId } = await openEdit(item);
  try {
    const ids = await listIds(cdp);
    console.log(`item ${item}: ${ids.length} photo(s), first = main`);
    for (const id of ids) console.log(`  ${id}  https://images.okidoki.st/${item}/${id}_8.jpg`);
  } finally {
    cdp.close();
    await closeTab(targetId);
  }
}

async function cmdDelete(item: string, ids: string[]) {
  if (ids.length === 0) die('give photo ids to delete (see `list`)');
  const { cdp, targetId } = await openEdit(item);
  try {
    await deletePhotos(cdp, ids);
    console.log(`left: ${(await listIds(cdp)).join(' ') || '(none)'}`);
  } finally {
    cdp.close();
    await closeTab(targetId);
  }
}

async function cmdReplace(item: string, dir: string, dry: boolean) {
  const abs = resolve(dir);
  if (!existsSync(abs)) die(`no such folder: ${abs}`);
  const files = await stripPhotos(abs).catch((e) => die(e.message));
  console.log(`prepared ${files.length} photo(s) without metadata from ${abs}`);

  const { cdp, targetId } = await openEdit(item);
  let ok = false;
  try {
    const old = await listIds(cdp);
    const plan = planReplace(old, files.length);
    console.log(`old: ${old.join(' ') || '(none)'}`);
    console.log(`plan: delete before upload [${plan.deleteFirst.join(' ')}], after [${plan.deleteAfter.join(' ')}]`);
    if (dry) {
      console.log('dry run — nothing changed');
      ok = true;
      return;
    }

    await deletePhotos(cdp, plan.deleteFirst);
    const keep = new Set(plan.deleteAfter);
    await upload(cdp, files);
    const fresh = await waitFor(
      async () => {
        const now = (await listIds(cdp)).filter((id) => !keep.has(id));
        const busy = await cdp.eval<boolean>(`!!document.querySelector('li.uploaded-photo:not([id^="photo_"]), .uploading, .progress:not(.hidden)')`);
        return now.length === files.length && !busy ? now : null;
      },
      `${files.length} uploaded photo(s) to appear`,
      120_000,
    );
    console.log(`uploaded: ${fresh.join(' ')}`);
    await deletePhotos(cdp, plan.deleteAfter);

    const final = await listIds(cdp);
    console.log(`now on the listing: ${final.join(' ')} (first = main)`);
    if (final.length !== files.length || final.some((id) => old.includes(id))) die('final photo set is not what was planned — check the edit page');
    ok = true;
  } finally {
    rmSync(join(files[0], '..'), { recursive: true, force: true });
    cdp.close();
    if (ok) await closeTab(targetId);
  }
}

const [cmd, item, ...rest] = process.argv.slice(2);
if (!cmd || !item || !/^\d+$/.test(item)) {
  die('usage: photos.ts list|delete|replace <itemId> [photoId...|<dir> [--dry]]');
}
if (cmd === 'list') await cmdList(item);
else if (cmd === 'delete') await cmdDelete(item, rest);
else if (cmd === 'replace') await cmdReplace(item, rest.find((a) => !a.startsWith('--')) ?? die('give a folder'), rest.includes('--dry'));
else die(`unknown command ${cmd}`);
process.exit(0);
