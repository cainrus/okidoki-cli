// okidoki install - set up the browser the AI works in, and wait for the person to log in.
//
//   node cli/install.ts [--wait <minutes>]      default 5
//
// Creates a separate Chrome profile (~/.okidoki-chrome), opens it in a visible window and
// waits until your listings are on screen. The Cloudflare box and the login are done by
// the person. While waiting, the script only reads tab addresses and titles; it does not
// attach to the page. Safe to run again: a ready browser is reported at once.
//
// Env: OKIDOKI_CDP_PORT (default 9233), OKIDOKI_CHROME (path to the Chrome binary).
// Exit codes: 0 ready, 1 error, 2 the person is needed (time ran out, window closed, blocked).

import { alive, ITEMS_URL, launch } from './browser.ts';
import { BLOCKED_HINT, DEFAULT_PORT, sleep } from './cdp.ts';
import { nextStep, type Step, type Tab } from './install-plan.ts';

function die(msg: string, code = 1): never {
  console.error(`okidoki install: ${msg}`);
  process.exit(code);
}

const TELL: Partial<Record<Step, string>> = {
  cloudflare: 'В окне Chrome поставьте галочку Cloudflare.',
  login: 'В окне Chrome войдите в okidoki. Входите только сюда, не в почту и не в другие сайты.',
};

const args = process.argv.slice(2);
const minutes = args.length === 0 ? 5 : Number(args[1]);
if (args.length && (args[0] !== '--wait' || args.length !== 2 || !(minutes > 0))) {
  die('usage: install.ts [--wait <minutes>]');
}

const api = (path: string, method = 'GET') => fetch(`http://127.0.0.1:${DEFAULT_PORT}${path}`, { method });
const openItems = () => api(`/json/new?${encodeURIComponent(ITEMS_URL)}`, 'PUT');

try {
  if (await alive()) await openItems();
  else await launch();
} catch (e) {
  die((e as Error).message);
}
console.log('Окно Chrome для okidoki открыто.');

const until = Date.now() + minutes * 60_000;
let told: Step | undefined;
while (Date.now() < until) {
  await sleep(1500);
  const tabs = await api('/json/list').then((r) => r.json() as Promise<Tab[]>, () => [] as Tab[]);
  const step = nextStep(tabs);
  if (step === 'ready') {
    console.log('Готово: вход выполнен, можно публиковать. После работы закройте это окно.');
    process.exit(0);
  }
  if (step === 'blocked') die(BLOCKED_HINT, 2);
  if (step === 'closed') die('окно закрыто до входа. Запустите команду ещё раз.', 2);
  // `loading` covers the new tab until its title appears, so this opens one tab, not many.
  if (step === 'elsewhere') await openItems().catch(() => undefined);
  if (TELL[step] && step !== told) console.log(TELL[step]);
  if (TELL[step]) told = step;
}
die(`за ${minutes} мин вход не завершён. Окно осталось открытым: закончите вход и запустите команду ещё раз.`, 2);
