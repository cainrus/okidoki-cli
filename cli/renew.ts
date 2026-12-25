// okidoki renew — bring EXPIRED listings back for another 30 days.
//
//   node cli/renew.ts list
//   node cli/renew.ts <itemId>... [--dry]
//   node cli/renew.ts --all [--dry]
//
// Works through the logged-in Chrome from `chrome.ts` (OKIDOKI_CDP_PORT, default 9233).
//
// The click is the cabinet's own "Продлить" button (data-action="activate").
// Observed: free for a private seller, no dialog, balance unchanged.
// If a dialog appears or the balance changes after a click, the command stops
// (exit 3): that is a paid path and the person decides.
//
// Exit codes: 0 done, 1 error, 2 the person is needed (browser down, Cloudflare,
// not logged in), 3 stopped before something possibly paid.

import { BLOCKED_HINT, closeTab, openTab, sleep, waitFor, type Cdp } from './cdp.ts';
import { classifyPage, daysLeft, pickTargets } from './renew-plan.ts';

const ITEMS_URL = 'https://www.okidoki.ee/ru/my/items/?pp=200';
// Expired listings sit on the "Неактивные" tab (?so=1), not on the default
// "Активные" one,
// so `list` has to read that tab.
const INACTIVE_URL = 'https://www.okidoki.ee/ru/my/items/?so=1&pp=200';
const OPEN_HINT = 'node cli/chrome.ts';

function die(msg: string, code = 1): never {
  console.error(`okidoki renew: ${msg}`);
  process.exit(code);
}

type Expired = { id: string; text: string };
type Snapshot = { expired: Expired[]; balance: string | null };

async function snapshot(cdp: Cdp): Promise<Snapshot> {
  return cdp.eval<Snapshot>(`(() => {
    const card = (el) => {
      for (let i = 0; i < 8 && el; i++, el = el.parentElement) {
        if (/Осталось|Срок размещения|Jäänud|aegus/i.test(el.innerText || '')) return el;
      }
      return null;
    };
    const expired = [...document.querySelectorAll('button.js-action[data-action="activate"][data-item]')].map((b) => ({
      id: b.dataset.item,
      text: (card(b)?.innerText || '').replace(/\\s+/g, ' ').slice(0, 120),
    }));
    const m = /(?:Баланс|Saldo)\\s+([\\d.,]+\\s*€)/.exec(document.body.innerText);
    return { expired, balance: m ? m[1] : null };
  })()`);
}

async function cardText(cdp: Cdp, id: string): Promise<string> {
  return cdp.eval<string>(`(() => {
    let el = document.querySelector('a[href*="/${id}/"]');
    for (let i = 0; i < 8 && el; i++, el = el.parentElement) {
      if (/Осталось|Срок размещения|Jäänud|aegus/i.test(el.innerText || '')) return el.innerText.replace(/\\s+/g, ' ');
    }
    return '';
  })()`);
}

async function loadItems(cdp: Cdp, url = ITEMS_URL): Promise<void> {
  await cdp.send('Page.navigate', { url });
  await waitFor(() => cdp.eval<boolean>(`document.readyState === 'complete'`), 'the items page to load');
  await sleep(1000);
  const kind = classifyPage(await cdp.eval<string>('document.title'));
  if (kind === 'blocked') die(BLOCKED_HINT, 2);
  if (kind === 'cloudflare') die('Cloudflare check is on screen: the person ticks it in the visible Chrome, then rerun', 2);
  if (kind !== 'items') die(`not the items page (${await cdp.eval<string>('document.title')}): log in in the visible Chrome, then rerun`, 2);
}

const args = process.argv.slice(2);
if (args.length === 0) die('usage: renew.ts list | <itemId>... [--dry] | --all [--dry]');

try {
  await fetch(`http://127.0.0.1:${process.env.OKIDOKI_CDP_PORT ?? 9233}/json/version`);
} catch {
  die(`the okidoki Chrome is not running. Start it with:\n  ${OPEN_HINT}\nthen the person passes Cloudflare / logs in`, 2);
}

const { cdp, targetId } = await openTab('about:blank');
let ok = false;
try {
  await loadItems(cdp, INACTIVE_URL);
  const before = await snapshot(cdp);
  console.log(`balance: ${before.balance ?? '?'}; expired: ${before.expired.length}`);
  for (const e of before.expired) console.log(`  ${e.id}  ${e.text}`);

  let picked: { ids: string[]; dry: boolean };
  try {
    picked = args[0] === 'list' ? { ids: [], dry: true } : pickTargets(before.expired.map((e) => e.id), args);
  } catch (e) {
    cdp.close(); // nothing touched: close the tab (process.exit skips finally)
    await closeTab(targetId);
    die((e as Error).message);
  }
  const { ids, dry } = picked;
  if (dry || ids.length === 0) {
    console.log(ids.length ? `dry run — would renew: ${ids.join(' ')}` : 'nothing to renew');
    ok = true;
  } else {
    for (const id of ids) {
      await cdp.eval(`document.querySelector('button.js-action[data-action="activate"][data-item="${id}"]').click()`);
      await sleep(3000);
      const dialog = await cdp.eval<string | null>(`(() => {
        const d = [...document.querySelectorAll('[role=dialog], .modal, .ok-modal, .popup, .ok-popup')].find((e) => e.offsetParent !== null);
        return d ? d.innerText.replace(/\\s+/g, ' ').slice(0, 300) : null;
      })()`);
      if (dialog) die(`a dialog appeared after renewing ${id} — maybe paid, left open for the person: ${dialog}`, 3);
      await waitFor(
        () => cdp.eval<boolean>(`!document.querySelector('button.js-action[data-action="activate"][data-item="${id}"]')`),
        `the renew button of ${id} to go away`,
        20_000,
      );
      console.log(`clicked: ${id}`);
    }

    await loadItems(cdp);
    const after = await snapshot(cdp);
    if (after.balance !== before.balance) die(`balance changed ${before.balance} -> ${after.balance}: check the cabinet`, 3);
    for (const id of ids) {
      const days = daysLeft(await cardText(cdp, id));
      if (days === null) die(`${id}: no "days left" on its card after renewing — check the cabinet`);
      console.log(`renewed: ${id}, ${days} days left`);
    }
    ok = true;
  }
} finally {
  cdp.close();
  if (ok) await closeTab(targetId);
}
process.exit(0);
