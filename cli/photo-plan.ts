// Pure planning for a photo replacement — no browser, so it is unit-tested.

export const MAX_PHOTOS = 10;

export type PhotoPlan = {
  /** Delete these old photos BEFORE uploading (only when old + new would not fit). */
  deleteFirst: string[];
  /** Delete these old photos AFTER the new ones are confirmed on the page. */
  deleteAfter: string[];
};

/**
 * Upload-then-delete keeps the listing from ever having zero photos. When the
 * site limit does not allow both sets at once, free just enough slots first.
 */
export function planReplace(oldIds: string[], newCount: number, max = MAX_PHOTOS): PhotoPlan {
  if (newCount < 1) throw new Error('nothing to upload');
  if (newCount > max) throw new Error(`okidoki takes at most ${max} photos, got ${newCount}`);
  const overflow = Math.max(0, oldIds.length + newCount - max);
  return { deleteFirst: oldIds.slice(0, overflow), deleteAfter: oldIds.slice(overflow) };
}

/** Photo ids on the edit page come as `<li id="photo_1001">`. */
export function photoIdsFromLiIds(liIds: string[]): string[] {
  return liIds.map((id) => /^photo_(\d+)$/.exec(id)?.[1]).filter((x): x is string => Boolean(x));
}

export function sortedImageFiles(names: string[]): string[] {
  return names.filter((n) => /\.(jpe?g|png|webp|heic|heif)$/i.test(n) && !n.startsWith('.')).sort();
}
