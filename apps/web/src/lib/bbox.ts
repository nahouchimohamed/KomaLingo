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

export function suggestedFontSize(bbox: number[]): number {
  const h = Math.max(12, (bbox[3] || 0) - (bbox[1] || 0));
  return Math.max(10, Math.min(18, Math.round(h * 0.14)));
}
