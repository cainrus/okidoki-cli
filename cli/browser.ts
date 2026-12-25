// The separate, visible Chrome that the commands work in and the person logs in to.
// Used by `install.ts` (first run) and `chrome.ts` (every later run).

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { DEFAULT_PORT, sleep } from './cdp.ts';

export const ITEMS_URL = 'https://www.okidoki.ee/ru/my/items/';
export const PROFILE_DIR = join(homedir(), '.okidoki-chrome');
const BIN = process.env.OKIDOKI_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

export const alive = () =>
  fetch(`http://127.0.0.1:${DEFAULT_PORT}/json/version`).then((r) => r.ok, () => false);

/**
 * Create the profile once: a name that tells it from the everyday Chrome, no offer to
 * save passwords, no Chrome account sign-in (it would sync the person's saved passwords
 * into a browser that other programs can drive). An existing profile is left as it is.
 */
export function createProfile(dir = PROFILE_DIR): boolean {
  const prefs = join(dir, 'Default', 'Preferences');
  if (existsSync(prefs)) return false;
  mkdirSync(join(dir, 'Default'), { recursive: true, mode: 0o700 });
  writeFileSync(
    prefs,
    JSON.stringify({
      profile: { name: 'okidoki AI' },
      credentials_enable_service: false,
      signin: { allowed: false, allowed_on_next_startup: false },
    }),
  );
  return true;
}

/** Start Chrome on `url` and wait for its port. Throws when Chrome is missing or silent. */
export async function launch(url = ITEMS_URL): Promise<void> {
  if (!existsSync(BIN)) {
    throw new Error(`Chrome not found at ${BIN}. Install it from https://www.google.com/chrome/`);
  }
  createProfile();
  spawn(
    BIN,
    [`--remote-debugging-port=${DEFAULT_PORT}`, `--user-data-dir=${PROFILE_DIR}`, '--no-first-run', '--no-default-browser-check', url],
    { detached: true, stdio: 'ignore' },
  ).unref();
  for (let i = 0; i < 40; i++) {
    await sleep(500);
    if (await alive()) return;
  }
  throw new Error(`Chrome did not answer on port ${DEFAULT_PORT} in 20 s`);
}
