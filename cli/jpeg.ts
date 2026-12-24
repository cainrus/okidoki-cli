// Find metadata blocks in a JPEG file. Pure, so it is unit-tested.

/**
 * Names of the blocks that can carry private data: EXIF/XMP (APP1), IPTC (APP13),
 * any other vendor block and comments. JFIF (APP0), the colour profile (APP2 ICC)
 * and Adobe's colour flag (APP14) hold no private data and are allowed.
 */
export function jpegMetadata(b: Uint8Array): string[] {
  if (b[0] !== 0xff || b[1] !== 0xd8) throw new Error('not a JPEG');
  const found: string[] = [];
  let i = 2;
  while (i + 3 < b.length) {
    if (b[i] !== 0xff) throw new Error(`broken JPEG at byte ${i}`);
    const marker = b[i + 1];
    if (marker === 0xff) {
      i++; // fill byte
      continue;
    }
    if (marker === 0xda || marker === 0xd9) return found; // pixels start, or the end
    const icc = marker === 0xe2 && String.fromCharCode(...b.subarray(i + 4, i + 15)) === 'ICC_PROFILE';
    if (marker === 0xfe) found.push('comment');
    else if (marker >= 0xe1 && marker <= 0xef && marker !== 0xee && !icc) found.push(`APP${marker - 0xe0}`);
    i += 2 + ((b[i + 2] << 8) | b[i + 3]);
  }
  throw new Error('truncated JPEG');
}
