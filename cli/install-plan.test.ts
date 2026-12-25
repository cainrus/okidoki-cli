import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { createProfile } from './browser.ts';
import { nextStep } from './install-plan.ts';

const tab = (path: string, title: string) => ({ type: 'page', url: `https://www.okidoki.ee${path}`, title });

test('the open tabs tell what the person has to do', () => {
  assert.equal(nextStep([tab('/ru/my/items/', 'Мои объявления – okidoki')]), 'ready');
  assert.equal(nextStep([tab('/ru/my/items/', 'Один момент…')]), 'cloudflare');
  assert.equal(nextStep([tab('/ru/my/items/', 'Attention Required! | Cloudflare')]), 'blocked');
  assert.equal(nextStep([tab('/ru/login/', 'Вход')]), 'login');
  assert.equal(nextStep([tab('/ru/my/items/', '')]), 'loading');
  assert.equal(nextStep([tab('/ru/', 'okidoki')]), 'elsewhere');
  assert.equal(nextStep([]), 'closed');
});

test('a login page of another site is not okidoki', () => {
  const google = { type: 'page', url: 'https://accounts.google.com/login', title: 'Мои объявления' };
  assert.equal(nextStep([google]), 'loading');
});

test('an open login tab wins over a stray okidoki tab', () => {
  assert.equal(nextStep([tab('/ru/', 'okidoki'), tab('/ru/login/', 'Вход')]), 'login');
});

test('the profile is created once and never overwritten', () => {
  const dir = mkdtempSync(join(tmpdir(), 'okidoki-'));
  try {
    const prefs = join(dir, 'Default', 'Preferences');
    assert.equal(createProfile(dir), true);
    assert.equal(JSON.parse(readFileSync(prefs, 'utf8')).credentials_enable_service, false);
    writeFileSync(prefs, 'mine');
    assert.equal(createProfile(dir), false);
    assert.equal(readFileSync(prefs, 'utf8'), 'mine');
  } finally {
    rmSync(dir, { recursive: true });
  }
});
