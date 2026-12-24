import assert from 'node:assert/strict';
import { test } from 'node:test';

import { toHtml, validate, type Listing } from './add-plan.ts';

const good: Listing = {
  category: [23, 361223],
  condition: 'used',
  price: 30,
  title_et: 'Lauamang Example',
  title_ru: 'Настольная игра Example',
  desc_et: 'Hea seisukord.',
  desc_ru: 'Хорошее состояние.',
  photos_dir: 'фото-публикация',
};

test('a good spec passes', () => {
  assert.deepEqual(validate(good), []);
});

test('Cyrillic in the Estonian text is refused', () => {
  assert.match(validate({ ...good, desc_et: 'vene keeles: Пример' }).join(), /desc_et: contains Cyrillic/);
});

test('a title over 60 chars is refused', () => {
  assert.match(validate({ ...good, title_ru: 'x'.repeat(61) }).join(), /title_ru: 61 chars/);
});

test('bullets become a list, other lines paragraphs, html is escaped', () => {
  assert.equal(toHtml('Intro <b>\n• one\n• two\n\nPickup'), '<p>Intro &lt;b&gt;</p><ul><li>one</li><li>two</li></ul><p>Pickup</p>');
});
