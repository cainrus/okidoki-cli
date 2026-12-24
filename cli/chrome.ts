// okidoki chrome - open the separate Chrome window the other commands work in.
//
//   node cli/chrome.ts
//
// It has its own profile folder (~/.okidoki-chrome), so your everyday Chrome is not
// touched and the okidoki login stays between runs. The debugging port listens on this
// computer only, but any program here can use it: close the window when you are done.
//
// Env: OKIDOKI_CDP_PORT (default 9233), OKIDOKI_CHROME (path to the Chrome binary).
// Exit codes: 0 open, 1 error.

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { DEFAULT_PORT, openTab, sleep } from './cdp.ts';

const URL = 'https://www.okidoki.ee/ru/my/items/';
const BIN = process.env.OKIDOKI_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const alive = () => fetch(`http://127.0.0.1:${DEFAULT_PORT}/json/version`).then((r) => r.ok, () => false);

if (await alive()) {
  const { cdp } = await openTab(URL);
  await cdp.send('Page.bringToFront');
  cdp.close();
  console.log('already running: opened a tab with your listings');
  process.exit(0);
}
if (!existsSync(BIN)) {
  console.error(`okidoki chrome: Chrome not found at ${BIN}. Install it from https://www.google.com/chrome/`);
  process.exit(1);
}
spawn(
  BIN,
  [`--remote-debugging-port=${DEFAULT_PORT}`, `--user-data-dir=${join(homedir(), '.okidoki-chrome')}`, '--no-first-run', '--no-default-browser-check', URL],
  { detached: true, stdio: 'ignore' },
).unref();
for (let i = 0; i < 40; i++) {
  await sleep(500);
  if (await alive()) {
    console.log('Chrome is open. Tick the Cloudflare box if it shows, and log in to okidoki.');
    process.exit(0);
  }
}
console.error(`okidoki chrome: Chrome did not answer on port ${DEFAULT_PORT} in 20 s`);
process.exit(1);
