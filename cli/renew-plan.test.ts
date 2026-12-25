import assert from 'node:assert/strict';
import { test } from 'node:test';

import { classifyPage, daysLeft, pickTargets } from './renew-plan.ts';

test('page kind comes from the title', () => {
  assert.equal(classifyPage('Мои объявления – okidoki'), 'items');
  assert.equal(classifyPage('Minu kuulutused – okidoki'), 'items');
  assert.equal(classifyPage('Один момент…'), 'cloudflare');
  assert.equal(classifyPage('Just a moment...'), 'cloudflare');
  assert.equal(classifyPage('Attention Required! | Cloudflare'), 'blocked');
  assert.equal(classifyPage('Страница не найдена – okidoki'), 'other');
});

test('--all takes every expired listing', () => {
  assert.deepEqual(pickTargets(['1', '2'], ['--all']), { ids: ['1', '2'], dry: false });
});

test('explicit ids must be expired ones', () => {
  assert.deepEqual(pickTargets(['1', '2'], ['2', '--dry']), { ids: ['2'], dry: true });
  assert.throws(() => pickTargets(['1'], ['3']), /not expired: 3/);
});

test('nothing named is a usage error, nothing expired is not', () => {
  assert.throws(() => pickTargets(['1'], []), /give item ids or --all/);
  assert.deepEqual(pickTargets([], ['--all']), { ids: [], dry: false });
});

test('days left is read off the card text', () => {
  assert.equal(daysLeft('Пример 20 € 1 Осталось 30 дней Продвигать'), 30);
  assert.equal(daysLeft('Jäänud 29 päeva'), 29);
  assert.equal(daysLeft('Срок размещения истёк Продлить'), null);
});
