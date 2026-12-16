import labels from "../labels.json";
import quantize from "@lokesh.dhakar/quantize";
import { colors as paletteNames, palette } from "../lib/engine.js";

let ortPromise;
let session;
const memo = new Map();

async function getOrt() {
  if (!ortPromise) {
    const url = self.location.origin + "/assets/ort.wasm.min.mjs";
    ortPromise = import(/* webpackIgnore: true */ url).then((mod) => {
      const ort = mod.default || mod;
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.wasmPaths = {
        mjs: self.location.origin + "/assets/ort-wasm-simd-threaded.mjs",
        wasm: new URL(
          "/assets/ort-wasm-simd-threaded.wasm",
          self.location.origin,
        ).href,
      };
      return ort;
    });
  }
  return ortPromise;
}

const hexToRgb = (hex) => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

const PALETTE_RGB = Object.fromEntries(
  paletteNames.map((k) => [k, hexToRgb(palette[k].hex)]),
);

function rgbToHsv(r, g, b) {
  const rn = r / 255,
    gn = g / 255,
    bn = b / 255;
  const max = Math.max(rn, gn, bn),
    min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d > 1e-5) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return [h, s, max];
}

function colorDistSq(a, b) {
  const rMean = (a[0] + b[0]) * 0.5;
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return (
    (2 + rMean / 256) * dr * dr +
    4 * dg * dg +
    (2 + (255 - rMean) / 256) * db * db
  );
}

// Perceptually calibrated fashion color naming
function nearestFashionColor(c) {
  const [r, g, b] = c;
  const [h, s, v] = rgbToHsv(r, g, b);

  // Dark achromatic & near-black fabrics
  if (v < 0.22 || (v < 0.30 && s < 0.22)) return "Black";

  // Bright neutral white vs light/medium grey
  if (s < 0.13 && v > 0.84) return "White";
  if (s < 0.14) return "Grey";

  // Warm off-whites / creams / beiges
  if (s < 0.24 && v > 0.80 && h >= 22 && h <= 65) return "Cream";
  if (s < 0.32 && v > 0.62 && h >= 18 && h <= 50) return "Beige";

  // Blues & Indigo/Navy denim
  if (h >= 195 && h <= 258) {
    if (v < 0.44) return "Navy";
    return "Blue";
  }
  if (h >= 165 && h < 195) {
    if (v < 0.40) return "Navy";
    return v > 0.66 && s < 0.55 ? "Mint" : "Green";
  }
  if (h >= 82 && h < 165) {
    if (s < 0.36 && v < 0.50) return "Olive";
    if (v > 0.72 && s < 0.46) return "Mint";
    return "Green";
  }
  if (h >= 58 && h < 82) {
    return v < 0.60 || s < 0.34 ? "Olive" : "Gold";
  }
  if (h >= 40 && h < 58) {
    if (v < 0.50) return "Brown";
    if (s < 0.34 && v > 0.76) return "Cream";
    return "Gold";
  }
  if (h >= 14 && h < 40) {
    if (v < 0.68 && s >= 0.20) return "Brown";
    if (s < 0.42 && v >= 0.68) return "Beige";
    return "Orange";
  }
  if (h >= 258 && h < 312) {
    return v < 0.32 && s < 0.32 ? "Navy" : "Purple";
  }
  if (h >= 312 && h < 348) return "Pink";
  if (h >= 348 || h < 14) {
    if (v < 0.46 && h >= 6 && h < 14) return "Brown";
    if (v > 0.74 && s < 0.52) return "Pink";
    return "Red";
  }

  return paletteNames.reduce((best, name) =>
    colorDistSq(PALETTE_RGB[name], c) < colorDistSq(PALETTE_RGB[best], c)
      ? name
      : best,
  );
}

// YCbCr human skin-tone detector (used only on clothes, never on brown/tan shoes or bags)
function isSkinPixel(r, g, b) {
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return (
    y > 70 &&
    cb >= 77 &&
    cb <= 127 &&
    cr >= 133 &&
    cr <= 173 &&
    r > g + 8 &&
    r > b + 16
  );
}

// Edge-aware connected-component BFS flood-fill from image borders + enclosed studio-white pocket cleanup.
function segmentForeground(data, w, h) {
  const n = w * h;
  const bg = new Uint8Array(n);
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    lum[i] = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
  }

  const grad = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      grad[i] =
        Math.abs(lum[i + 1] - lum[i - 1]) + Math.abs(lum[i + w] - lum[i - w]);
    }
  }

  const queue = new Int32Array(n);
  const seedR = new Uint8Array(n);
  const seedG = new Uint8Array(n);
  const seedB = new Uint8Array(n);
  let head = 0;
  let tail = 0;

  let bSumR = 0,
    bSumG = 0,
    bSumB = 0,
    bBright = 0,
    bCount = 0;

  const pushSeed = (x, y) => {
    const idx = y * w + x;
    if (bg[idx]) return;
    bg[idx] = 1;
    const o = idx * 4;
    const r = data[o],
      g = data[o + 1],
      b = data[o + 2];
    seedR[idx] = r;
    seedG[idx] = g;
    seedB[idx] = b;
    queue[tail++] = idx;
    bCount++;
    if (Math.min(r, g, b) > 215 && Math.max(r, g, b) - Math.min(r, g, b) < 22) {
      bBright++;
      bSumR += r;
      bSumG += g;
      bSumB += b;
    }
  };

  for (let x = 0; x < w; x++) {
    pushSeed(x, 0);
    pushSeed(x, h - 1);
  }
  for (let y = 1; y < h - 1; y++) {
    pushSeed(0, y);
    pushSeed(w - 1, y);
  }

  const dirs = [-1, 1, -w, w];
  while (head < tail) {
    const u = queue[head++];
    const ux = u % w;
    const uy = (u / w) | 0;
    const uo = u * 4;
    const uc = [data[uo], data[uo + 1], data[uo + 2]];
    const sc = [seedR[u], seedG[u], seedB[u]];

    for (let d = 0; d < 4; d++) {
      if (d === 0 && ux === 0) continue;
      if (d === 1 && ux === w - 1) continue;
      if (d === 2 && uy === 0) continue;
      if (d === 3 && uy === h - 1) continue;
      const v = u + dirs[d];
      if (bg[v]) continue;

      if (grad[v] > 70) continue;

      const vo = v * 4;
      const vc = [data[vo], data[vo + 1], data[vo + 2]];
      if (colorDistSq(uc, vc) < 2400 && colorDistSq(sc, vc) < 6800) {
        bg[v] = 1;
        seedR[v] = sc[0];
        seedG[v] = sc[1];
        seedB[v] = sc[2];
        queue[tail++] = v;
      }
    }
  }

  // Strip enclosed studio-white pockets (e.g. between legs / under arms) ONLY if border is bright studio wall
  // AND enough real non-wall foreground remains (so pure white garments/sneakers stay 100% intact!).
  const brightStudioBg = bBright > bCount * 0.4;
  if (brightStudioBg && bBright > 0) {
    const borderMean = [
      Math.round(bSumR / bBright),
      Math.round(bSumG / bBright),
      Math.round(bSumB / bBright),
    ];
    const pocket = new Uint8Array(bg);
    let remaining = 0;
    for (let i = 0; i < n; i++) {
      if (pocket[i]) continue;
      const o = i * 4;
      const r = data[o],
        g = data[o + 1],
        b = data[o + 2];
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      if (
        minC > 224 &&
        maxC - minC < 18 &&
        colorDistSq(borderMean, [r, g, b]) < 1200
      ) {
        pocket[i] = 1;
      } else {
        remaining++;
      }
    }
    if (remaining / n >= 0.14) {
      bg.set(pocket);
    }
  }

  // Compute tight foreground bounding box
  const rowCounts = new Int32Array(h);
  const colCounts = new Int32Array(w);
  let fgCount = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!bg[y * w + x]) {
        rowCounts[y]++;
        colCounts[x]++;
        fgCount++;
      }
    }
  }

  let minY = 0,
    maxY = h - 1,
    minX = 0,
    maxX = w - 1;
  const minRowPx = Math.max(3, Math.round(w * 0.04));
  const minColPx = Math.max(3, Math.round(h * 0.04));
  while (minY < h - 1 && rowCounts[minY] < minRowPx) minY++;
  while (maxY > minY && rowCounts[maxY] < minRowPx) maxY--;
  while (minX < w - 1 && colCounts[minX] < minColPx) minX++;
  while (maxX > minX && colCounts[maxX] < minColPx) maxX--;

  return {
    bg,
    fgCount,
    fgRatio: fgCount / n,
    brightStudioBg,
    bbox: [
      minX / w,
      minY / h,
      Math.max(0.15, (maxX - minX + 1) / w),
      Math.max(0.15, (maxY - minY + 1) / h),
    ],
  };
}

function dotUnit(embed, v, vNorm) {
  let sum = 0;
  for (let i = 0; i < embed.length; i++) sum += embed[i] * v[i];
  return sum / vNorm;
}

async function ensureSession() {
  const ort = await getOrt();
  if (!session) {
    const modelUrl = self.location.origin + "/assets/clip.onnx";
    let modelBytes;
    try {
      const cache = await caches.open("atelier-clip-v1");
      let res = await cache.match(modelUrl);
      if (!res) {
        res = await fetch(modelUrl);
        if (res.ok) await cache.put(modelUrl, res.clone());
      }
      if (res?.ok) modelBytes = new Uint8Array(await res.arrayBuffer());
    } catch {}
    session = await ort.InferenceSession.create(modelBytes || modelUrl, {
      executionProviders: ["wasm"],
    });
  }
  return { ort, session };
}

async function embedRegion(image, rect) {
  const [rx, ry, rw, rh] = rect;
  const sx = Math.max(0, Math.min(image.width - 1, Math.round(rx * image.width)));
  const sy = Math.max(
    0,
    Math.min(image.height - 1, Math.round(ry * image.height)),
  );
  const sw = Math.max(
    16,
    Math.min(image.width - sx, Math.round(rw * image.width)),
  );
  const sh = Math.max(
    16,
    Math.min(image.height - sy, Math.round(rh * image.height)),
  );

  // Neutral mid-grey letterbox prevents CLIP from being biased toward "white"
  const scale = 224 / Math.max(sw, sh);
  const dw = Math.round(sw * scale);
  const dh = Math.round(sh * scale);
  const dx = Math.round((224 - dw) / 2);
  const dy = Math.round((224 - dh) / 2);

  const clipCanvas = new OffscreenCanvas(224, 224);
  const c = clipCanvas.getContext("2d", { willReadFrequently: true });
  c.fillStyle = "#808080";
  c.fillRect(0, 0, 224, 224);
  c.drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh);

  const d = c.getImageData(0, 0, 224, 224).data;
  const n = 224 * 224;
  const pixels = new Float32Array(n * 3);
  for (let channel = 0; channel < 3; channel++) {
    const mean = [0.48145466, 0.4578275, 0.40821073][channel];
    const std = [0.26862954, 0.26130258, 0.27577711][channel];
    for (let i = 0; i < n; i++) {
      pixels[channel * n + i] = (d[4 * i + channel] / 255 - mean) / std;
    }
  }

  const { ort, session: sess } = await ensureSession();
  const output = await sess.run({
    pixel_values: new ort.Tensor("float32", pixels, [1, 3, 224, 224]),
  });
  const v = output.image_embeds.data;
  let normSq = 0;
  for (let i = 0; i < v.length; i++) normSq += v[i] * v[i];
  const vNorm = Math.sqrt(normSq) || 1;

  const colorCanvas = new OffscreenCanvas(160, 160);
  const cc = colorCanvas.getContext("2d", { willReadFrequently: true });
  cc.drawImage(image, sx, sy, sw, sh, 0, 0, 160, 160);

  return { v, vNorm, colorCtx: cc, sx, sy, sw, sh };
}

// 2-Stage Unconstrained Hierarchical Classifier (Category -> Subtype + Pattern)
function classifyHierarchical(v, vNorm) {
  const catProto = {};
  for (const [cat, emb] of labels.categories) {
    catProto[cat] = dotUnit(emb, v, vNorm);
  }

  const byCat = {};
  for (const [cat, name, emb] of labels.garments) {
    const score = dotUnit(emb, v, vNorm);
    if (!byCat[cat]) byCat[cat] = [];
    byCat[cat].push({ cat, name, score });
  }

  const catRanked = Object.entries(byCat)
    .map(([cat, list]) => {
      list.sort((a, b) => b.score - a.score);
      const top1 = list[0].score;
      const proto = catProto[cat] ?? top1;
      const combined = 0.45 * proto + 0.55 * top1;
      return {
        category: cat,
        subCategory: list[0].name,
        subScore: top1,
        protoScore: proto,
        score: combined,
        list,
      };
    })
    .sort((a, b) => b.score - a.score);

  const best = catRanked[0];
  const second = catRanked[1] || { score: 0 };

  let pattern = "Solid";
  if (
    best.category === "Top" ||
    best.category === "Bottom" ||
    best.category === "Outerwear"
  ) {
    const patScores = Object.fromEntries(
      labels.patterns.map(([p, emb]) => [p, dotUnit(emb, v, vNorm)]),
    );
    const solid = patScores.Solid || 0;
    const altPats = Object.entries(patScores)
      .filter(([p]) => p !== "Solid")
      .sort((a, b) => b[1] - a[1]);
    if (altPats.length && altPats[0][1] > solid + 0.01 && altPats[0][1] > 0.235) {
      pattern = altPats[0][0];
    }
  }

  return {
    category: best.category,
    subCategory: best.subCategory,
    score: best.subScore,
    combined: best.score,
    altScore: second.score,
    margin: best.score - second.score,
    pattern,
    catMap: Object.fromEntries(catRanked.map((x) => [x.category, x])),
  };
}

// Pixel-First Foreground Color Extraction with Edge-Aware BFS + Enclosed Pocket Cleanup + CLIP Tie-Breaking
function extractCleanColors(colorCtx, v, vNorm, category, pattern = "Solid") {
  const W = 160,
    H = 160;
  const data = colorCtx.getImageData(0, 0, W, H).data;
  const seg = segmentForeground(data, W, H);
  const excludeSkin =
    category === "Top" || category === "Bottom" || category === "Outerwear";

  const samples = [];
  const sampleWeights = [];
  const rawForQuantize = [];

  const collect = (useMask, useSkin) => {
    samples.length = 0;
    sampleWeights.length = 0;
    rawForQuantize.length = 0;

    const [bx, by, bw, bh] = seg.bbox;
    const cx = bx + bw * 0.5;
    const cy = by + bh * 0.5;
    const sigX = Math.max(0.18, bw * 0.34);
    const sigY = Math.max(0.18, bh * 0.34);

    for (let y = 6; y < H - 6; y += 2) {
      const ny = y / H;
      for (let x = 6; x < W - 6; x += 2) {
        if (useMask && seg.bg[y * W + x]) continue;
        const o = (y * W + x) * 4;
        const r = data[o],
          g = data[o + 1],
          b = data[o + 2];
        if (useSkin && isSkinPixel(r, g, b)) continue;

        const nx = x / W;
        const dx = (nx - cx) / sigX;
        const dy = (ny - cy) / sigY;
        const [, sat] = rgbToHsv(r, g, b);
        const spatial = Math.exp(-0.5 * (dx * dx + dy * dy)) + 0.1;
        // Mild chromatic salience boosts vivid garments on busy outdoor backgrounds
        const w = spatial * (1 + 0.35 * sat);
        samples.push([r, g, b]);
        sampleWeights.push(w);
        rawForQuantize.push([r, g, b]);
        if (spatial > 0.72) rawForQuantize.push([r, g, b]);
      }
    }
  };

  collect(true, excludeSkin);
  if (samples.length < 45) collect(true, false);
  if (samples.length < 40) {
    samples.length = 0;
    sampleWeights.length = 0;
    rawForQuantize.length = 0;
    for (let y = 44; y < 116; y += 2) {
      for (let x = 44; x < 116; x += 2) {
        const o = (y * W + x) * 4;
        const c = [data[o], data[o + 1], data[o + 2]];
        if (excludeSkin && isSkinPixel(c[0], c[1], c[2])) continue;
        samples.push(c);
        sampleWeights.push(1);
        rawForQuantize.push(c);
      }
    }
  }

  const bins = rawForQuantize.length
    ? quantize(rawForQuantize, 6)?.palette() || [rawForQuantize[0]]
    : [[128, 128, 128]];
  const binWeights = new Float64Array(bins.length);
  const binSumR = new Float64Array(bins.length);
  const binSumG = new Float64Array(bins.length);
  const binSumB = new Float64Array(bins.length);

  let totalW = 0;
  for (let s = 0; s < samples.length; s++) {
    const c = samples[s];
    const w = sampleWeights[s];
    let best = 0;
    let bestD = colorDistSq(bins[0], c);
    for (let i = 1; i < bins.length; i++) {
      const d = colorDistSq(bins[i], c);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    binWeights[best] += w;
    binSumR[best] += c[0] * w;
    binSumG[best] += c[1] * w;
    binSumB[best] += c[2] * w;
    totalW += w;
  }
  totalW = totalW || 1;

  const pixelVotes = new Map();
  const rgbByColor = new Map();
  bins.forEach((_, i) => {
    const w = binWeights[i] / totalW;
    if (w < 0.01) return;
    const meanRgb = [
      Math.round(binSumR[i] / binWeights[i]),
      Math.round(binSumG[i] / binWeights[i]),
      Math.round(binSumB[i] / binWeights[i]),
    ];
    const name = nearestFashionColor(meanRgb);
    pixelVotes.set(name, (pixelVotes.get(name) || 0) + w);
    const prev = rgbByColor.get(name);
    if (!prev || w > prev.w) {
      rgbByColor.set(name, { rgb: meanRgb, w });
    }
  });

  const sortedPixels = [...pixelVotes.entries()].sort((a, b) => b[1] - a[1]);

  // CLIP semantic color scores
  const clipRanked = labels.colors
    .map(([name, emb]) => ({ name, score: dotUnit(emb, v, vNorm) }))
    .sort((a, b) => b.score - a.score);
  const maxClip = clipRanked[0].score;
  const minClip = clipRanked[clipRanked.length - 1].score;
  const span = Math.max(0.02, maxClip - minClip);
  const clipScoreMap = Object.fromEntries(clipRanked.map((x) => [x.name, x.score]));
  const clipNormMap = Object.fromEntries(
    clipRanked.map((x) => [x.name, (x.score - minClip) / span]),
  );

  let mainName = sortedPixels[0]?.[0] || "Grey";
  const topW = sortedPixels[0]?.[1] || 0;
  const topRgb = rgbByColor.get(mainName)?.rgb;

  // 1. Disambiguate light neutral White vs Grey vs Cream using CLIP (e.g. white sneakers vs light grey sweater)
  if (topRgb && (mainName === "Grey" || mainName === "White" || mainName === "Cream")) {
    const [, sat, val] = rgbToHsv(topRgb[0], topRgb[1], topRgb[2]);
    if (sat < 0.14 && val >= 0.72 && val <= 0.90) {
      const wScore = clipScoreMap.White || 0;
      const gScore = clipScoreMap.Grey || 0;
      if (wScore > gScore + 0.005) mainName = "White";
      else if (gScore > wScore + 0.005) mainName = "Grey";
    }
    // Cool-tinted grey from downscaled blue/white plaid (e.g. checked shirt)
    if (
      mainName === "Grey" &&
      topRgb[2] > topRgb[0] + 8 &&
      (clipRanked[0].name === "Blue" || clipRanked[0].name === "Navy")
    ) {
      mainName = clipRanked[0].name;
    }
  }

  // 2. If CLIP's #1 color is a vibrant garment color ALSO visibly present in foreground (>= 10%),
  //    promote it over dark outdoor background/shadow Black/Grey (e.g. Gold & Black varsity jacket on dark bike)
  const clipTop = clipRanked[0];
  const isNeutral = (n) => n === "Black" || n === "Grey" || n === "White";
  if (
    isNeutral(mainName) &&
    !isNeutral(clipTop.name) &&
    (pixelVotes.get(clipTop.name) || 0) >= 0.10 &&
    clipTop.score - (clipScoreMap[mainName] || 0) >= 0.012
  ) {
    mainName = clipTop.name;
  } else if (sortedPixels.length > 1 && topW < 0.50) {
    // 3. Pixel-first tie-breaker strictly among colors observed in foreground (>= 10%)
    const candidates = sortedPixels
      .filter(([, pw]) => pw >= 0.10)
      .map(([name, pw]) => ({
        name,
        score: pw * 0.76 + (clipNormMap[name] || 0) * 0.24,
      }))
      .sort((a, b) => b.score - a.score);
    if (candidates.length) mainName = candidates[0].name;
  }

  let secondary =
    sortedPixels.find(([name, pw]) => name !== mainName && pw >= 0.15)?.[0] ||
    "";
  if (!secondary && pattern === "Checked") {
    secondary = mainName === "White" ? "Navy" : "White";
  }

  const sampled = rgbByColor.get(mainName)?.rgb;
  const fabricRGB =
    sampled && nearestFashionColor(sampled) === mainName
      ? sampled
      : PALETTE_RGB[mainName];

  return {
    colorName: mainName,
    detectedColor: mainName,
    secondaryColor: secondary,
    fabricRGB,
  };
}

async function cropDataUrl(image, sx, sy, sw, sh) {
  const maxDim = Math.max(sw, sh);
  const scale = Math.min(1, 440 / maxDim);
  const cw = Math.max(1, Math.round(sw * scale));
  const ch = Math.max(1, Math.round(sh * scale));
  const c = new OffscreenCanvas(cw, ch);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#16161b";
  ctx.fillRect(0, 0, cw, ch);
  ctx.drawImage(image, sx, sy, sw, sh, 0, 0, cw, ch);
  const blob = await c.convertToBlob({ type: "image/jpeg", quality: 0.8 });
  const buf = await blob.arrayBuffer();
  let bin = "";
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return "data:image/jpeg;base64," + btoa(bin);
}

function buildGarmentRecord(cls, colorData, photo) {
  const { category, subCategory, score, pattern } = cls;
  const formal =
    /blazer|loafers|heels|trousers|button-down|blouse|trench|coat/i.test(
      subCategory,
    );
  const sport =
    /joggers|leggings|shorts|tank top|sneakers|hoodie|sweatshirt|graphic tee/i.test(
      subCategory,
    );
  const warmth = /coat|sweater|hoodie|jacket|puffer|cardigan|sweatshirt/i.test(
    subCategory,
  )
    ? 3
    : /shorts|tank|crop|T-shirt|graphic tee|sandals/i.test(subCategory)
      ? 1
      : 2;

  return {
    photo,
    category,
    subCategory,
    pattern: pattern || "Solid",
    colorName: colorData.colorName,
    detectedColor: colorData.detectedColor,
    secondaryColor: colorData.secondaryColor || "",
    fabricRGB: colorData.fabricRGB,
    name: `${colorData.colorName} ${subCategory}`,
    uncertain: score < 0.215 || cls.margin < 0.008,
    formality: formal ? 3 : sport ? 1 : 2,
    warmth,
    occasions: formal
      ? ["Smart Casual", "Work", "Date Night"]
      : sport
        ? ["Casual", "Athleisure"]
        : ["Casual", "Smart Casual"],
  };
}

async function detect(input) {
  const photo = typeof input === "string" ? input : input.photo;
  const singleOnly = typeof input === "object" && Boolean(input.singleOnly);
  const cacheKey = singleOnly ? "single:" + photo : photo;
  if (memo.has(cacheKey)) return memo.get(cacheKey);

  const image = await createImageBitmap(await (await fetch(photo)).blob());
  try {
    const full = await embedRegion(image, [0, 0, 1, 1]);
    const fullClass = classifyHierarchical(full.v, full.vNorm);

    if (singleOnly) {
      const singleColors = extractCleanColors(
        full.colorCtx,
        full.v,
        full.vNorm,
        fullClass.category,
        fullClass.pattern,
      );
      const payload = {
        items: [buildGarmentRecord(fullClass, singleColors, photo)],
      };
      memo.set(cacheKey, payload);
      return payload;
    }

    const fullData = full.colorCtx.getImageData(0, 0, 160, 160).data;
    const fullSeg = segmentForeground(fullData, 160, 160);
    const [bx, by, bw, bh] = fullSeg.bbox;
    const aspect = image.height / Math.max(1, image.width);

    const isIsolatedShoeOrAcc =
      (fullClass.category === "Shoes" || fullClass.category === "Accessory") &&
      fullClass.score >= 0.255 &&
      fullClass.margin >= 0.015;

    const detectedItems = [];

    if (!isIsolatedShoeOrAcc) {
      const fgAspect = (bh * image.height) / Math.max(1, bw * image.width);

      // Case A: Wide side-by-side flat-lay (distinct items on left & right)
      if (aspect < 0.88 && fgAspect < 0.92 && bw > 0.55) {
        const leftRect = [bx, by, bw * 0.5, bh];
        const rightRect = [bx + bw * 0.5, by, bw * 0.5, bh];
        const [leftR, rightR] = await Promise.all([
          embedRegion(image, leftRect),
          embedRegion(image, rightRect),
        ]);
        const leftC = classifyHierarchical(leftR.v, leftR.vNorm);
        const rightC = classifyHierarchical(rightR.v, rightR.vNorm);

        if (
          leftC.category !== rightC.category &&
          leftC.score >= 0.245 &&
          rightC.score >= 0.245
        ) {
          for (const [reg, cls] of [
            [leftR, leftC],
            [rightR, rightC],
          ]) {
            const colors = extractCleanColors(
              reg.colorCtx,
              reg.v,
              reg.vNorm,
              cls.category,
              cls.pattern,
            );
            const crop = await cropDataUrl(
              image,
              reg.sx,
              reg.sy,
              reg.sw,
              reg.sh,
            );
            detectedItems.push(buildGarmentRecord(cls, colors, crop));
          }
        }
      }

      // Case B: Vertical portrait / full-body / outfit photo anchored to foreground bbox
      if (!detectedItems.length && aspect >= 0.85) {
        const px0 = Math.max(0, bx - 0.04);
        const pw = Math.min(1 - px0, bw + 0.08);

        // Anatomical portrait bands anchored to foreground bbox:
        // Head: 0..13% | Upper (shirt/jacket): 13..50% | Lower (shorts/pants/skirt): 43..79% | Shoes: 78..100%
        const upperY = by + bh * 0.13;
        const upperH = bh * 0.37;
        const lowerY = by + bh * 0.43;
        const lowerH = bh * 0.36;

        const upperRect = [
          px0,
          Math.max(0, upperY),
          pw,
          Math.min(1 - Math.max(0, upperY), upperH),
        ];
        const lowerRect = [
          px0,
          Math.max(0, lowerY),
          pw,
          Math.min(1 - Math.max(0, lowerY), lowerH),
        ];

        const upper = await embedRegion(image, upperRect);
        const upClass = classifyHierarchical(upper.v, upper.vNorm);

        let lower = await embedRegion(image, lowerRect);
        let lowClass = classifyHierarchical(lower.v, lower.vNorm);

        const upperValid =
          (upClass.category === "Top" || upClass.category === "Outerwear") &&
          upClass.score >= 0.228 &&
          upClass.margin >= 0.003;

        let lowerValid =
          lowClass.category === "Bottom" &&
          lowClass.score >= 0.232 &&
          lowClass.margin >= 0.008 &&
          !(upperValid && upClass.subCategory === "dress");

        // Seated / angled outdoor poses (e.g. person on motorcycle or bench): check lower-right / lower-left
        if (upperValid && !lowerValid && !fullSeg.brightStudioBg && upClass.subCategory !== "dress") {
          const altRects = [
            [bx + bw * 0.34, by + bh * 0.58, bw * 0.64, bh * 0.40],
            [bx + bw * 0.02, by + bh * 0.58, bw * 0.64, bh * 0.40],
          ];
          for (const rect of altRects) {
            const altReg = await embedRegion(image, rect);
            const altCls = classifyHierarchical(altReg.v, altReg.vNorm);
            if (
              altCls.category === "Bottom" &&
              altCls.score >= 0.242 &&
              altCls.margin >= 0.001
            ) {
              lower = altReg;
              lowClass = altCls;
              lowerValid = true;
              break;
            }
          }
        }

        // Only multi-split when BOTH upper (Top/Outerwear) and lower (Bottom) are independently confirmed!
        if (upperValid && lowerValid) {
          const upColors = extractCleanColors(
            upper.colorCtx,
            upper.v,
            upper.vNorm,
            upClass.category,
            upClass.pattern,
          );
          const upPhoto = await cropDataUrl(
            image,
            upper.sx,
            upper.sy,
            upper.sw,
            upper.sh,
          );
          detectedItems.push(buildGarmentRecord(upClass, upColors, upPhoto));

          const lowColors = extractCleanColors(
            lower.colorCtx,
            lower.v,
            lower.vNorm,
            "Bottom",
            lowClass.pattern,
          );
          const lowPhoto = await cropDataUrl(
            image,
            lower.sx,
            lower.sy,
            lower.sw,
            lower.sh,
          );
          detectedItems.push(buildGarmentRecord(lowClass, lowColors, lowPhoto));

          // Also detect clearly visible Shoes at the bottom of a full-body outfit!
          const feetY = Math.min(0.84, by + bh * 0.78);
          const feetH = Math.min(1 - feetY, Math.max(0.16, bh * 0.22));
          const feetReg = await embedRegion(image, [px0, feetY, pw, feetH]);
          const feetClass = classifyHierarchical(feetReg.v, feetReg.vNorm);
          if (
            feetClass.category === "Shoes" &&
            feetClass.score >= 0.260 &&
            feetClass.margin >= 0.012
          ) {
            const shoeColors = extractCleanColors(
              feetReg.colorCtx,
              feetReg.v,
              feetReg.vNorm,
              "Shoes",
            );
            const shoePhoto = await cropDataUrl(
              image,
              feetReg.sx,
              feetReg.sy,
              feetReg.sw,
              feetReg.sh,
            );
            detectedItems.push(
              buildGarmentRecord(feetClass, shoeColors, shoePhoto),
            );
          }
        }
      }
    }

    // Single-Garment Fallback (clean full photo!)
    if (!detectedItems.length) {
      const singleColors = extractCleanColors(
        full.colorCtx,
        full.v,
        full.vNorm,
        fullClass.category,
        fullClass.pattern,
      );
      detectedItems.push(buildGarmentRecord(fullClass, singleColors, photo));
    }

    const payload = { items: detectedItems };
    if (memo.size >= 40) memo.delete(memo.keys().next().value);
    memo.set(cacheKey, payload);
    return payload;
  } finally {
    image.close();
  }
}

self.onmessage = async ({ data }) => {
  try {
    self.postMessage(await detect(data));
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
