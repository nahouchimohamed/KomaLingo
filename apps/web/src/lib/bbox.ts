export function clampBox(box: number[], width: number, height: number): number[] {
  let [x1, y1, x2, y2] = box;
  x1 = Math.max(0, Math.min(width, x1));
  y1 = Math.max(0, Math.min(height, y1));
  x2 = Math.max(0, Math.min(width, x2));
  y2 = Math.max(0, Math.min(height, y2));
  if (x2 < x1) [x1, x2] = [x2, x1];
  if (y2 < y1) [y1, y2] = [y2, y1];
  // Keep a usable minimum so boxes don't collapse while resizing.
  if (x2 - x1 < 8) x2 = Math.min(width, x1 + 8);
  if (y2 - y1 < 8) y2 = Math.min(height, y1 + 8);
  // API RegionStatus.bbox is list[int] — fractional drag coords used to 422.
  return [x1, y1, x2, y2].map((n) => Math.round(n));
}

export function regionArea(bbox: number[]): number {
  const [x1, y1, x2, y2] = bbox;
  return Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
}

/** Drop tiny leftover OCR boxes (small black flecks / junk detections). */
export function dropTinyRegions<T extends { bbox: number[] }>(
  regions: T[],
  opts?: { minW?: number; minH?: number; minArea?: number },
): T[] {
  const minW = opts?.minW ?? 22;
  const minH = opts?.minH ?? 22;
  const minArea = opts?.minArea ?? 500;
  return regions.filter((region) => {
    const [x1, y1, x2, y2] = region.bbox;
    const w = x2 - x1;
    const h = y2 - y1;
    return w >= minW && h >= minH && w * h >= minArea;
  });
}
