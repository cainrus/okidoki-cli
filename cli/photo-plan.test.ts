import assert from 'node:assert/strict';
import { test } from 'node:test';

import { photoIdsFromLiIds, planReplace, sortedImageFiles } from './photo-plan.ts';

test('everything fits: upload first, delete all old after', () => {
  assert.deepEqual(planReplace(['1', '2', '3', '4', '5'], 5), { deleteFirst: [], deleteAfter: ['1', '2', '3', '4', '5'] });
});

test('over the limit: free just enough slots before upload', () => {
  assert.deepEqual(planReplace(['1', '2', '3', '4', '5', '6', '7'], 5), {
    deleteFirst: ['1', '2'],
    deleteAfter: ['3', '4', '5', '6', '7'],
  });
});

test('ten new photos replace ten old: all old go first', () => {
  const old = Array.from({ length: 10 }, (_, i) => String(i));
  assert.deepEqual(planReplace(old, 10).deleteFirst, old);
});

test('refuses empty and oversized uploads', () => {
  assert.throws(() => planReplace([], 0), /nothing to upload/);
  assert.throws(() => planReplace([], 11), /at most 10/);
});

test('reads photo ids from li ids, ignores the rest', () => {
  assert.deepEqual(photoIdsFromLiIds(['photo_1001', 'photo_x', 'other', 'photo_1002']), ['1001', '1002']);
});

test('keeps image files only, in name order', () => {
  assert.deepEqual(sortedImageFiles(['02.jpg', '.DS_Store', 'notes.txt', '01.JPEG', '03.heic']), ['01.JPEG', '02.jpg', '03.heic']);
});
