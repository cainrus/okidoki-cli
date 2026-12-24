// Re-encode photos through Chrome so that no metadata (EXIF, GPS) reaches okidoki.
//
// Drawing the picture on a canvas keeps the pixels only. Chrome cannot read HEIC, so
// those files first go through `sips`, which is part of macOS. The result is checked
// again byte by byte: a file that still carries metadata is never uploaded.

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';

import { closeTab, openTab } from './cdp.ts';
import { jpegMetadata } from './jpeg.ts';
import { MAX_PHOTOS, sortedImageFiles } from './photo-plan.ts';

const MAX_SIDE = 1600;

/** Clean copies of every image in `dir`, name order, in a new temp folder (the caller removes it). */
export async function stripPhotos(dir: string): Promise<string[]> {
  const names = sortedImageFiles(readdirSync(dir));
  if (names.length === 0) throw new Error(`no images in ${dir}`);
  if (names.length > MAX_PHOTOS) throw new Error(`${names.length} photos > okidoki limit ${MAX_PHOTOS}`);

  const out = mkdtempSync(join(tmpdir(), 'okidoki-photos-'));
  let tab: Awaited<ReturnType<typeof openTab>> | undefined;
  try {
    tab = await openTab('about:blank');
    const files: string[] = [];
    for (const [i, name] of names.entries()) {
      let src = join(dir, name);
      const heic = /\.hei[cf]$/i.test(name);
      const converted = join(out, `heic-${i}.jpg`);
      if (heic) {
        execFileSync('/usr/bin/sips', ['-s', 'format', 'jpeg', src, '--out', converted], { stdio: 'ignore' });
        src = converted;
      }
      const ext = extname(src).slice(1).toLowerCase();
      const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
      const encoded = await tab.cdp.eval<string>(`(async () => {
        const bytes = Uint8Array.from(atob(${JSON.stringify(readFileSync(src).toString('base64'))}), (c) => c.charCodeAt(0));
        const bmp = await createImageBitmap(new Blob([bytes], { type: '${mime}' }), { imageOrientation: 'from-image' });
        const k = Math.min(1, ${MAX_SIDE} / Math.max(bmp.width, bmp.height));
        const c = document.createElement('canvas');
        c.width = Math.round(bmp.width * k);
        c.height = Math.round(bmp.height * k);
        const g = c.getContext('2d');
        g.fillStyle = '#fff'; // transparent PNG -> white, not black
        g.fillRect(0, 0, c.width, c.height);
        g.imageSmoothingQuality = 'high';
        g.drawImage(bmp, 0, 0, c.width, c.height);
        return c.toDataURL('image/jpeg', 0.9).split(',')[1];
      })()`);
      if (heic) rmSync(converted);
      const clean = Buffer.from(encoded, 'base64');
      const left = jpegMetadata(clean);
      if (left.length) throw new Error(`metadata survived in ${name} (${left.join(', ')}) - refusing to upload`);
      const dst = join(out, `${String(i + 1).padStart(2, '0')}.jpg`);
      writeFileSync(dst, clean);
      files.push(dst);
    }
    return files;
  } catch (e) {
    rmSync(out, { recursive: true, force: true });
    throw e;
  } finally {
    if (tab) {
      tab.cdp.close();
      await closeTab(tab.targetId);
    }
  }
}
