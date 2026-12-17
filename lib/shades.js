// Classify a representative measured swatch. Keep its actual RGB for rendering.
export function shade([r, g, b]) {
  const hi = Math.max(r, g, b),
    lo = Math.min(r, g, b),
    d = hi - lo,
    s = d / Math.max(hi, 1);
  const hue =
    d === 0
      ? 0
      : ((hi === r
          ? (g - b) / d
          : hi === g
            ? 2 + (b - r) / d
            : 4 + (r - g) / d) *
          60 +
          360) %
        360;
  if (hi < 37 || (hi < 68 && d < 14)) return "Black";
  if (hi > 209 && hue >= 28 && hue <= 64 && d >= 14 && s < 0.22) return "Cream";
  if (hi >= 62 && hi < 159 && s >= 0.105 && d >= 12 && hue >= 54 && hue < 93)
    return "Olive";
  if (d < 10 || s < 0.096 || (d < 17 && hi < 153))
    return hi >= 218 ? "White" : "Grey";
  if (hue >= 189 && hue < 257) {
    if (hi < 107 && d > 18) return "Navy";
    if (s < 0.19 && hi < 174 && d < 23) return "Grey";
    if (hi >= 183 && s < 0.45) return "Sky blue";
    return "Blue";
  }
  if (hue >= 162 && hue < 189) return hi >= 168 && s < 0.55 ? "Mint" : "Teal";
  if (hue >= 84 && hue < 162)
    return hi > 172 && s < 0.5
      ? "Mint"
      : hue < 108 && hi < 155
        ? "Olive"
        : "Green";
  if (hue >= 55 && hue < 84) return hi < 157 || s < 0.48 ? "Olive" : "Yellow";
  if (hue >= 40 && hue < 55)
    return hi < 125
      ? "Brown"
      : s < 0.38
        ? "Beige"
        : hi > 193 && hue >= 46
          ? "Yellow"
          : "Gold";
  if (hue >= 13 && hue < 40)
    return hi < 156 || (hi < 195 && s > 0.31 && s < 0.62)
      ? "Brown"
      : s < 0.44
        ? "Beige"
        : "Orange";
  if (hue >= 257 && hue < 310) return "Purple";
  if (hi < 139) return "Burgundy";
  if ((hue >= 310 && hue < 346) || (hi > 184 && s < 0.52)) return "Pink";
  return "Red";
}
const linear = Array.from({ length: 256 }, (_, i) => {
  const x = i / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
});
function lab(rgb) {
  const [r, g, b] = rgb.map((x) => linear[Math.round(x)]);
  const l = Math.cbrt(0.412221 * r + 0.536333 * g + 0.051446 * b),
    m = Math.cbrt(0.211903 * r + 0.6807 * g + 0.107397 * b),
    s = Math.cbrt(0.088302 * r + 0.281719 * g + 0.629979 * b);
  return [
    0.210454 * l + 0.793618 * m - 0.004072 * s,
    1.977998 * l - 2.428592 * m + 0.450594 * s,
    0.025904 * l + 0.782772 * m - 0.808676 * s,
  ];
}
const dist = (a, b) =>
  Math.hypot(a[0] - b[0], 1.4 * (a[1] - b[1]), 1.4 * (a[2] - b[2]));
// Quantized histogram followed by perceptual mode clustering. A shadow within
// one hue should not consume the second swatch of a patterned garment.
export function swatches(data, weights) {
  const bins = new Map();
  for (let i = 0; i < weights.length; i++) {
    const w = weights[i];
    if (!w) continue;
    const r = data[i * 4],
      g = data[i * 4 + 1],
      b = data[i * 4 + 2];
    const id = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    let bin = bins.get(id);
    if (!bin) {
      bin = { w: 0, acc: [0, 0, 0] };
      bins.set(id, bin);
    }
    bin.w += w;
    bin.acc[0] += r * w;
    bin.acc[1] += g * w;
    bin.acc[2] += b * w;
  }
  const clusters = [];
  for (const bin of [...bins.values()].sort((a, b) => b.w - a.w)) {
    const rgb = bin.acc.map((x) => Math.round(x / bin.w)),
      v = lab(rgb);
    const near = clusters.find((c) => dist(c.lab, v) < 0.098);
    if (near) {
      near.w += bin.w;
      for (let j = 0; j < 3; j++) near.acc[j] += bin.acc[j];
    } else clusters.push({ ...bin, lab: v });
  }
  const total = clusters.reduce((s, c) => s + c.w, 0) || 1;
  return clusters
    .sort((a, b) => b.w - a.w)
    .map((c) => {
      const rgb = c.acc.map((v) => Math.round(v / c.w));
      return { rgb, name: shade(rgb), weight: c.w / total };
    });
}
export function contrast(mainSwatch, other) {
  return (
    other.name !== mainSwatch.name &&
    other.weight > 0.074 &&
    dist(lab(mainSwatch.rgb), lab(other.rgb)) > 0.18
  );
}
