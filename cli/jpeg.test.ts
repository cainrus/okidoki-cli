import assert from 'node:assert/strict';
import { test } from 'node:test';

import { jpegMetadata } from './jpeg.ts';

const seg = (marker: number, body: string) => [0xff, marker, 0, body.length + 2, ...Buffer.from(body, 'latin1')];
const jpeg = (...segs: number[][]) => Uint8Array.from([0xff, 0xd8, ...segs.flat(), 0xff, 0xda, 0, 2, 0xff, 0xd9]);

test('JFIF and a colour profile are fine', () => {
  assert.deepEqual(jpegMetadata(jpeg(seg(0xe0, 'JFIF\0'), seg(0xe2, 'ICC_PROFILE\0abc'))), []);
});

test('EXIF, IPTC and comments are found', () => {
  assert.deepEqual(jpegMetadata(jpeg(seg(0xe1, 'Exif\0\0'), seg(0xed, 'Photoshop'), seg(0xfe, 'hi'))), ['APP1', 'APP13', 'comment']);
});

test('not a JPEG and a cut file are errors, not "clean"', () => {
  assert.throws(() => jpegMetadata(Uint8Array.from([1, 2, 3])), /not a JPEG/);
  assert.throws(() => jpegMetadata(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0])), /truncated/);
});
