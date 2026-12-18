// CCTV layout shared by the renderer (draws the feeds) and the UI (frames and labels on top).
import { MAP } from '/shared/map.js';

export const CAM_OFFSET = { x: 0, y: 18, z: 15 }; // where every camera sits relative to what it looks at: about 40° from straight down, so wall fronts and players' fronts show
export const TILT = Math.cos(Math.atan2(CAM_OFFSET.z, CAM_OFFSET.y)); // ground depth shrinks by this on screen
// Each camera shows exactly one sixth of the office (3 across, 2 down), so the feeds tile with no repeats.
export const FEED_AREA = { w: MAP.width / 3, h: MAP.height / 2 };
export const feedCenter = (i) => ({ x: ((i % 3) + 0.5) * FEED_AREA.w, y: (i < 3 ? 0.5 : 1.5) * FEED_AREA.h });

// Feed rectangles in CSS pixels (top-left origin) for a W×H screen: the 3×2 grid, or one feed enlarged.
// Each keeps its area's true shape, so the grid is the office in one piece with black bars around it.
export function feedRects(W, H, zoom) {
  const areaH = FEED_AREA.h * TILT;
  if (zoom !== null) {
    const s = Math.min(W / FEED_AREA.w, H / areaH);
    const w = FEED_AREA.w * s;
    const h = areaH * s;
    return [{ i: zoom, x: (W - w) / 2, y: (H - h) / 2, w, h }];
  }
  const s = Math.min(W / (3 * FEED_AREA.w), H / (2 * areaH));
  const w = FEED_AREA.w * s;
  const h = areaH * s;
  const x0 = (W - 3 * w) / 2;
  const y0 = (H - 2 * h) / 2;
  return MAP.cameras.map((c, i) => ({ i, x: x0 + (i % 3) * w, y: y0 + (i < 3 ? 0 : h), w, h }));
}
