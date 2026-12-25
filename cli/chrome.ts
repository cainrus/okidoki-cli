// okidoki chrome - open the separate Chrome window the other commands work in.
//
//   node cli/chrome.ts
//
// First time: use `node cli/install.ts`, it also waits for the login.
// The window has its own profile folder (~/.okidoki-chrome), so your everyday Chrome is
// not touched and the okidoki login stays between runs. The debugging port listens on this
// computer only, but any program here can use it: close the window when you are done.
//
// Env: OKIDOKI_CDP_PORT (default 9233), OKIDOKI_CHROME (path to the Chrome binary).
// Exit codes: 0 open, 1 error.

import { alive, ITEMS_URL, launch } from './browser.ts';
import { openTab } from './cdp.ts';

if (await alive()) {
  const { cdp } = await openTab(ITEMS_URL);
  await cdp.send('Page.bringToFront');
  cdp.close();
  console.log('already running: opened a tab with your listings');
  process.exit(0);
}
try {
  await launch();
  console.log('Chrome is open. Tick the Cloudflare box if it shows, and log in to okidoki.');
} catch (e) {
  console.error(`okidoki chrome: ${(e as Error).message}`);
  process.exit(1);
}
