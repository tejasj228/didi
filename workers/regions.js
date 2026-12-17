// ATR label IDs for the SegFormer clothes parser. Coordinates are fractions
// of the original image. No assumption that the person fills the frame.
import { photoLength } from "../lib/garment.js";
export const N = 128;
const SIZE = N * N;
export function bounds(mask) {
  let x0 = N,
    x1 = 0,
    y0 = N,
    y1 = 0,
    pixels = 0;
  for (let i = 0; i < SIZE; i++)
    if (mask[i]) {
      const x = i % N,
        y = (i / N) | 0;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      pixels++;
    }
  return pixels
    ? {
        mask,
        pixels,
        x: x0 / N,
        minY: y0 / N,
        w: (x1 - x0 + 1) / N,
        h: (y1 - y0 + 1) / N,
        maxY: (y1 + 1) / N,
      }
    : null;
}
function components(mask, min) {
  const pending = new Int32Array(SIZE),
    seen = new Uint8Array(SIZE),
    out = [];
  for (let i = 0; i < SIZE; i++)
    if (mask[i] && !seen[i]) {
      let size = 1;
      pending[0] = i;
      seen[i] = 1;
      for (let j = 0; j < size; j++) {
        const k = pending[j];
        for (const adj of [
          k - N,
          k + N,
          k % N ? k - 1 : -1,
          k % N < N - 1 ? k + 1 : -1,
        ]) {
          if (mask[adj] && !seen[adj]) {
            seen[adj] = 1;
            pending[size++] = adj;
          }
        }
      }
      if (size >= min) {
        const m = new Uint8Array(SIZE);
        for (let j = 0; j < size; j++) m[pending[j]] = 1;
        out.push(bounds(m));
      }
    }
  return out.sort((a, b) => b.pixels - a.pixels);
}
export function rect(region, pad = 0.06) {
  const startX = Math.max(0, region.x - pad * region.w),
    startY = Math.max(0, region.minY - pad * region.h);
  return [
    startX,
    startY,
    Math.min(1, region.x + region.w * (1 + pad)) - startX,
    Math.min(1, region.maxY + region.h * pad) - startY,
  ];
}
export function merge(parts) {
  const m = new Uint8Array(SIZE);
  for (const p of parts) for (let j = 0; j < SIZE; j++) m[j] |= p.mask[j];
  return bounds(m);
}
export function detectLayout(labels) {
  const part = (...ids) => {
    const parts = components(
      labels.map((i) => +ids.includes(i)),
      6,
    );
    return merge(parts.filter((p) => p.pixels >= parts[0].pixels * 0.06));
  };
  const face = part(11),
    arm = part(14, 15),
    leg = part(12, 13),
    foot = part(9, 10);
  const top = part(4),
    trousers = part(6),
    skirt = part(5),
    dress = part(7);
  const bottom =
    (skirt?.pixels || 0) > (trousers?.pixels || 0) ? skirt : trousers;
  const hasHead = face?.pixels >= 52 && face.minY < 0.33 && face.maxY < 0.55;
  const hasArm = arm?.pixels > 65 && arm.h > 0.14;
  const hasLeg = leg?.pixels > 75 && leg.minY > 0.4;
  const hasShoes = foot?.pixels > 28 && foot.minY > 0.55;
  const human = Boolean(
    (hasHead && (hasArm || hasLeg || hasShoes)) ||
    ((hasArm || hasLeg) && hasShoes && bottom?.pixels > 400),
  );
  const list = [];
  const add = (kind, part, meta = {}) => {
    if (part) list.push({ ...part, kind, ...meta });
  };
  const validTop = top?.h >= 0.198 && top.pixels >= 230 && top.minY < 0.55;
  const validLow =
    bottom?.h >= 0.18 &&
    bottom.pixels >= 220 &&
    (!validTop || bottom.minY > top.minY + top.h * 0.42);
  const full = validTop && validLow && top.maxY < bottom.maxY - 0.095;
  const separatingDress =
    dress?.pixels > 450 &&
    dress.h > 0.35 &&
    dress.pixels > (top?.pixels || 0) * 0.52;
  const legFit = photoLength(bottom, leg, foot);
  if (separatingDress) {
    add("dress", dress, { lengthFit: foot && photoLength(dress, leg, foot) });
  } else {
    if (validTop && (full || !validLow || top.pixels > bottom.pixels * 0.9)) {
      let sleeveFit;
      if (hasArm && arm.minY >= top.minY - 0.02) {
        const drop = (arm.minY - top.minY) / top.h;
        sleeveFit =
          drop < 0.16
            ? "Sleeveless"
            : drop < 0.52
              ? "Short"
              : drop < 0.68
                ? "Elbow"
                : drop < 0.84
                  ? "Three-quarter"
                  : "Long";
      }
      add("upper", top, { sleeveFit });
    }
    if (validLow && (full || !validTop || bottom.pixels >= top.pixels * 0.9))
      add(bottom === skirt ? "skirt" : "pants", bottom, { lengthFit: legFit });
  }
  if (hasShoes && (hasHead || full || separatingDress)) add("shoes", foot);
  for (const [label, name, min] of [
    [1, "hat", 40],
    [3, "sunglasses", 13],
    [8, "belt", 33],
    [16, "bag", 105],
    [17, "scarf", 52],
  ]) {
    const item = part(label);
    if (
      item?.pixels >= min &&
      (label !== 16 || item.h > 0.135) &&
      (label !== 8 || item.w > item.h * 1.3)
    )
      add(name, item);
  }
  return { human, hasHead, hasLeg, full, list, face, leg, foot, top, bottom };
}
// Isolated flat-lay objects on a uniform backdrop. Include separate articles
// of the same class and retain the holes between handles and trouser legs.
export function splitFlat(data) {
  const edge = [[], [], []];
  for (let i = 0; i < SIZE; i++)
    if (i < N || i >= SIZE - N || i % N === 0 || i % N === N - 1)
      for (let j = 0; j < 3; j++) edge[j].push(data[4 * i + j]);
  const bg = edge.map((a) => a.sort((x, y) => x - y)[a.length >> 1]);
  const variation = Math.max(
    ...edge.map(
      (a) => a[Math.floor(a.length * 0.85)] - a[Math.floor(a.length * 0.15)],
    ),
  );
  if (variation > 55) return [];
  const mask = new Uint8Array(SIZE);
  for (let i = 0; i < SIZE; i++) {
    const dif = Math.hypot(...bg.map((v, k) => data[i * 4 + k] - v));
    if (dif > Math.max(29, variation * 1.25)) mask[i] = 1;
  }
  const parts = components(mask, 65).filter((p) => p.w > 0.055 && p.h > 0.055);
  if (!parts.length || parts.length > 12) return [];
  const merged = [];
  for (const part of parts) {
    const j = merged.findIndex(
      (r) =>
        Math.min(r.x + r.w, part.x + part.w) - Math.max(r.x, part.x) > -0.018 &&
        Math.min(r.maxY, part.maxY) - Math.max(r.minY, part.minY) > -0.018,
    );
    if (j === -1) merged.push(part);
    else merged[j] = merge([part, merged[j]]);
  }
  const biggest = Math.max(...merged.map((p) => p.pixels));
  return merged
    .filter((p) => p.pixels > biggest * 0.1 && p.pixels > 124)
    .slice(0, 8);
}
