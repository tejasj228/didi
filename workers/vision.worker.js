import { fillDetails } from "../lib/editor.js";
import { photoLength } from "../lib/garment.js";
import products from "./products.json";
import labels from "../labels.json";
import { shade, swatches, contrast } from "../lib/shades.js";
import { bounds, detectLayout, splitFlat, rect, merge, N } from "./regions.js";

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
  const sx = Math.max(
    0,
    Math.min(image.width - 1, Math.round(rx * image.width)),
  );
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

  return { v, vNorm, sx, sy, sw, sh };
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
    if (
      altPats.length &&
      altPats[0][1] > solid + 0.01 &&
      altPats[0][1] > 0.235
    ) {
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

async function cropDataUrl(image, sx, sy, sw, sh) {
  const maxDim = Math.max(sw, sh);
  const scale = Math.min(1, 480 / maxDim);
  const cw = Math.max(1, Math.round(sw * scale));
  const ch = Math.max(1, Math.round(sh * scale));
  const c = new OffscreenCanvas(cw, ch);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#16161b";
  ctx.fillRect(0, 0, cw, ch);
  ctx.drawImage(image, sx, sy, sw, sh, 0, 0, cw, ch);
  const blob = await c.convertToBlob({ type: "image/jpeg", quality: 0.86 });
  const buf = await blob.arrayBuffer();
  let bin = "";
  const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return "data:image/jpeg;base64," + btoa(bin);
}

function buildGarmentRecord(cls, colorData, photo) {
  const { category, subCategory, score, pattern } = cls;
  return {
    photo,
    category,
    subCategory,
    pattern: pattern || "Solid",
    ...colorData,
    editedFields: [],
    name: `${colorData.colorName} ${subCategory}`,
    uncertain: score < 0.215 || cls.margin < 0.008,
  };
}

let parser, saliency;
function imageTensor(ort, image, edge, scale = 1, mirror = false) {
  const ctx = new OffscreenCanvas(edge, edge).getContext("2d", {
    willReadFrequently: true,
  });
  ctx.fillStyle = "#bebebe";
  ctx.fillRect(0, 0, edge, edge);
  if (mirror) {
    ctx.translate(edge, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(image, ((1 - scale) * edge) / 2, 0, edge * scale, edge * scale);
  const data = ctx.getImageData(0, 0, edge, edge).data,
    L = edge * edge,
    values = new Float32Array(3 * L);
  for (let k = 0; k < 3; k++) {
    const mean = [0.485, 0.456, 0.406][k],
      dev = [0.229, 0.224, 0.225][k];
    for (let j = 0; j < L; j++)
      values[k * L + j] = (data[4 * j + k] / 255 - mean) / dev;
  }
  return new ort.Tensor("float32", values, [1, 3, edge, edge]);
}
async function parse(image, alternate = false) {
  const ort = await getOrt();
  parser ??= await ort.InferenceSession.create(
    self.location.origin + "/assets/parse-b0-v1.onnx",
    { executionProviders: ["wasm"] },
  );
  const scale = alternate ? 0.9 : 1;
  const result = await parser.run({
    pixel_values: imageTensor(ort, image, 512, scale, alternate),
  });
  const logits = result[parser.outputNames[0]].data,
    ids = new Uint8Array(N * N);
  for (let i = 0; i < ids.length; i++) {
    const x = ((i % N) + 0.5) / N,
      y = (Math.floor(i / N) + 0.5) / N;
    const off = alternate
      ? Math.floor(y * scale * N) * N +
        Math.floor(((1 - x) * scale + (1 - scale) / 2) * N)
      : i;
    for (let c = 1; c < 18; c++)
      if (logits[c * ids.length + off] > logits[ids[i] * ids.length + off])
        ids[i] = c;
  }
  return detectLayout(ids);
}

// A product photo taken in a room or outdoors has no clean border to key out.
// Load the small foreground model lazily for those images alone.
async function foreground(image) {
  const ort = await getOrt();
  saliency ??= await ort.InferenceSession.create(
    self.location.origin + "/assets/salient-v1.onnx",
    { executionProviders: ["wasm"] },
  );
  const result = await saliency.run(
    { [saliency.inputNames[0]]: imageTensor(ort, image, 320) },
    [saliency.outputNames[0]],
  );
  const mask = result[saliency.outputNames[0]].data;
  const ids = new Uint8Array(N * N);
  for (let i = 0; i < ids.length; i++) {
    const x = Math.floor((((i % N) + 0.5) * 320) / N),
      y = Math.floor(((Math.floor(i / N) + 0.5) * 320) / N);
    ids[i] = +(mask[y * 320 + x] > 0.52);
  }
  const area = bounds(ids);
  return area?.pixels > 950 && area.pixels < N * N * 0.94 ? area : null;
}

const scoreOf = (x, item) => dotUnit(item[1], x.v, x.vNorm);
const productCategories = Object.fromEntries(
  labels.garments.map(([category, name]) => [name, category]),
);

function classify(view) {
  const out = classifyHierarchical(view.v, view.vNorm);
  const ranked = products
    .map(([name, bias, w]) => ({
      name,
      score: bias + dotUnit(w, view.v, view.vNorm),
    }))
    .sort((a, b) => b.score - a.score);
  const first = ranked[0],
    category = productCategories[first.name],
    diff = first.score - ranked[1].score;
  const visual = out.catMap[category];
  // Product evidence is strongest for isolated catalog items. Keep the
  // finer text label when the product head can only predict a broad family.
  if (
    visual &&
    ((first.score > 0.315 && diff > 0.068) ||
      (first.score > 0.195 &&
        visual.score >= out.combined - 0.012 &&
        diff > 0.036))
  ) {
    if (category !== out.category) out.margin = Math.min(0.009, diff * 0.04);
    out.category = category;
    out.subCategory =
      first.name === "jacket" ||
      (first.name === "handbag" && /bag/.test(visual.subCategory)) ||
      (first.name === "T-shirt" && /graphic|polo/.test(visual.subCategory))
        ? visual.subCategory
        : first.name;
    if (first.name === "handbag" && first.score > 0.55)
      out.subCategory = "handbag";
    out.score = visual.subScore;
  }
  const capris = out.catMap.Bottom.list.find((x) => x.name === "capris");
  if (
    (capris.score >= out.score - 0.006 &&
      capris.score > 0.253 &&
      ranked.slice(0, 3).some((x) => productCategories[x.name] === "Bottom")) ||
    (first.name === "capris" && first.score > 0.25)
  ) {
    if (
      !/legging/.test(out.subCategory) ||
      capris.score > out.score ||
      ranked.slice(0, 2).some((x) => x.name === "capris" && x.score > 0.115)
    ) {
      out.category = "Bottom";
      out.subCategory = /legging/.test(out.subCategory)
        ? "capri leggings"
        : "capris";
    }
  }
  out.product = first;
  out.ranked = ranked.slice(0, 3);
  return out;
}
function refine(cls, region, whole) {
  const { kind, sleeveFit, lengthFit } = region;
  const by = cls.catMap;
  const best = (cat, match) => by[cat].list.find((i) => match.test(i.name));
  let cat = cls.category;
  let name = cls.subCategory;
  if (kind === "pants" || kind === "skirt") {
    cat = "Bottom";
    const original = whole.category === "Bottom" ? whole : cls;
    name = original.catMap.Bottom.list.find((i) => !/skirt/.test(i.name)).name;
    if (whole.category === "Bottom" && whole.subCategory !== "crop top")
      name = whole.subCategory;
    if (kind === "skirt") name = "skirt";
    else if (lengthFit === "Capri")
      name = /jean|denim/.test(name)
        ? "denim capris"
        : /legging/.test(name)
          ? "capri leggings"
          : "capris";
    else if (lengthFit === "Knee" || lengthFit === "Short") {
      name =
        /denim|jeans/.test(name) ||
        best(cat, /denim shorts/).score >= by.Bottom.subScore - 0.009
          ? "denim shorts"
          : lengthFit === "Knee"
            ? "bermuda shorts"
            : "shorts";
    } else if (lengthFit === "Full" && /capri|short/.test(name))
      name = by.Bottom.list.find((x) =>
        /jeans|trousers|joggers|leggings/.test(x.name),
      ).name;
  } else if (kind === "upper") {
    const jacket =
      by.Outerwear.score > by.Top.score ||
      (whole.category === "Outerwear" && whole.margin > 0.006);
    cat = jacket ? "Outerwear" : "Top";
    name = by[cat].subCategory;
    if (
      whole.category === "Top" &&
      cat === "Top" &&
      whole.margin > 0.009 &&
      !/crop/.test(whole.subCategory)
    )
      name = whole.subCategory;
    if (jacket && whole.category === "Outerwear") name = whole.subCategory;
    if (!jacket) {
      if (/dress/.test(name))
        name = by.Top.list.find((i) => !i.name.includes("dress")).name;
      if (
        sleeveFit === "Short" &&
        /sweater|sweatshirt|long sleeve|hoodie/.test(name)
      )
        name = best(cat, /T-shirt|graphic|polo/).name;
      if (sleeveFit === "Sleeveless" && /tank|cami/.test(name))
        name = "tank top";
      if (
        sleeveFit === "Short" &&
        name === "jersey" &&
        best(cat, /T-shirt/).score >= by.Top.subScore - 0.024
      )
        name = "T-shirt";
    }
  } else if (kind === "dress") {
    cat = "Top";
    name = /dress|kurta/.test(whole.subCategory)
      ? whole.subCategory
      : best(cat, /dress|kurta/).name;
  } else if (kind === "shoes") {
    cat = "Shoes";
    name = by.Shoes.subCategory;
    if (region.pixels < 340) name = "shoes";
  } else if (kind) {
    cat = "Accessory";
    name =
      kind === "bag"
        ? best(cat, /bag|backpack/).name
        : kind === "hat"
          ? best(cat, /hat|cap|beanie/).name
          : kind;
  }
  return {
    ...cls,
    category: cat,
    subCategory: name,
    margin: cat === cls.category ? cls.margin : 0,
  };
}
const all = { x: 0, minY: 0, w: 1, h: 1, maxY: 1 };
function measured(image, region, cls, embedding) {
  const side = 224;
  const ctx = new OffscreenCanvas(side, side).getContext("2d", {
    willReadFrequently: true,
  });
  ctx.drawImage(
    image,
    region.x * image.width,
    region.minY * image.height,
    region.w * image.width,
    region.h * image.height,
    0,
    0,
    side,
    side,
  );
  const data = ctx.getImageData(0, 0, side, side).data;
  const weights = new Float32Array(side * side),
    sleeves = new Float32Array(side * side);
  const flags = region.mask;
  let n = 0;
  for (let j = 0; j < weights.length; j++) {
    const x = ((j % side) + 0.5) / side,
      y = (Math.floor(j / side) + 0.5) / side;
    const i =
      Math.floor((region.minY + y * region.h) * N) * N +
      Math.floor((region.x + x * region.w) * N);
    if (flags && !flags[i]) continue;
    const edge =
      flags && !(flags[i - 1] && flags[i + 1] && flags[i - N] && flags[i + N]);
    const center = Math.exp(
      -((x - 0.5) ** 2 + (y - 0.5) ** 2) * (flags ? 3 : 13),
    );
    let weight = (edge ? 0.09 : 1) * center;
    // Tiny foot masks frequently include the ankle. Prefer the lower shoe panel.
    if (region.kind === "shoes") {
      weight *= 0.12 + 1.8 * y * y;
      if (
        region.pixels < 225 &&
        y < 0.65 &&
        data[4 * j] - data[4 * j + 2] > 54 &&
        data[4 * j] > 123
      )
        weight *= 0.12;
    }
    const panel = region.kind === "upper" && Math.abs(x - 0.5) > 0.29;
    if (panel) {
      sleeves[j] = weight;
      n++;
    }
    weights[j] = weight * (panel ? 0.4 : 1);
  }
  const groups = swatches(data, weights);
  const main = groups[0] || { name: "Grey", rgb: [128, 128, 128] };
  const colors = labels.colors
    .map((c) => [c[0], scoreOf(embedding, c)])
    .sort((a, b) => b[1] - a[1]);
  const [r, g, b] = main.rgb;
  let name = main.name;
  if (name === "Grey" && b > r + 9 && cls.pattern === "Checked") name = "Navy";
  if (name === "Grey" && b > r + 10 && cls.category === "Bottom" && b > 164)
    name = "Sky blue";
  if (
    name === "White" &&
    Math.min(...main.rgb) < 219 &&
    colors.find((x) => x[0] === "Grey")[1] >
      colors.find((x) => x[0] === "White")[1]
  )
    name = "Grey";
  if (
    name === "Grey" &&
    b > r + 7 &&
    ["Navy", "Blue", "Sky blue"].includes(colors[0][0])
  )
    name = colors[0][0];
  if (
    name === "Grey" &&
    Math.min(...main.rgb) > 187 &&
    colors[0][0] === "White"
  )
    name = "White";
  // Keep the light and dark yarn tones of repeating checks. A blended pixel
  // midway between the two is unsuitable as the ground of a woven plaid.
  let threadColors;
  if (cls.pattern === "Checked" || cls.pattern === "Striped") {
    const tones = [];
    for (let j = 0; j < weights.length; j++) {
      if (weights[j] < 0.44) continue;
      const h = j * 4;
      tones.push([data[h], data[h + 1], data[h + 2]]);
    }
    const luminance = (c) => c[0] + 2 * c[1] + c[2];
    if (tones.length > 16) {
      tones.sort((a, b) => luminance(a) - luminance(b));
      const pick = (q) => tones[Math.floor((tones.length - 1) * q)];
      const a = pick(0.055),
        b = pick(0.955);
      if (luminance(b) - luminance(a) > 100) threadColors = [a, b];
    }
  }
  const sleeve =
    n > 600 &&
    swatches(data, sleeves).find((c) => c.weight > 0.12 && contrast(main, c));
  const accent =
    sleeve && contrast(main, sleeve)
      ? sleeve
      : groups.find((c) => contrast(main, c));
  return {
    threadColors,
    sleeveAccent: !!sleeve,
    fabricRGB: main.rgb,
    colorName: name,
    detectedColor: name,
    secondaryColor: accent?.name || "",
    secondaryRGB: accent?.rgb || null,
    detectedSecondary: accent?.name || "",
  };
}

// Preserve the actual front panel rather than inventing a graphic. The mask is
// eroded by one cell to keep the person/background off the garment UV border.
async function capture(image, r, cls) {
  if (!r.mask || r.w * image.width < 28 || r.h * image.height < 28) return null;
  const scale = Math.min(
    1024 / Math.max(r.w * image.width, r.h * image.height),
    1,
  );
  const w = Math.round(r.w * image.width * scale),
    h = Math.round(r.h * image.height * scale);
  const canvas = new OffscreenCanvas(w, h),
    ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(
    image,
    r.x * image.width,
    r.minY * image.height,
    r.w * image.width,
    r.h * image.height,
    0,
    0,
    w,
    h,
  );
  const pixels = ctx.getImageData(0, 0, w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i =
        Math.floor((r.minY + ((y + 0.5) / h) * r.h) * N) * N +
        Math.floor((r.x + ((x + 0.5) / w) * r.w) * N);
      if (!(
        r.mask[i] &&
        r.mask[i - 1] &&
        r.mask[i + 1] &&
        r.mask[i - N] &&
        r.mask[i + N]
      ))
        pixels.data[(y * w + x) * 4 + 3] = 0;
    }
  ctx.putImageData(pixels, 0, 0);
  const blob = await canvas.convertToBlob({
    type: "image/webp",
    quality: 0.94,
  });
  return new FileReaderSync().readAsDataURL(blob);
}

async function detect(input) {
  const photo = typeof input === "string" ? input : input.photo;
  const single = !!input.singleOnly;
  const key = (single ? "single:" : "multi:") + photo;
  if (memo.has(key)) return memo.get(key);
  const image = await createImageBitmap(
    input.original || (await (await fetch(photo)).blob()),
  );
  try {
    const view = await embedRegion(image, [0, 0, 1, 1]),
      whole = classify(view);
    const c = new OffscreenCanvas(N, N).getContext("2d");
    c.drawImage(image, 0, 0, N, N);
    const flat = splitFlat(c.getImageData(0, 0, N, N).data);
    const isolated =
      ["Shoes", "Accessory"].includes(whole.category) && whole.margin > 0.011;
    let layout;
    try {
      layout = await parse(image);
    } catch (e) {
      console.warn("Clothing masks unavailable", e);
    }
    // A second view gives the parser room below a seated/cropped person, where
    // it often joins the lower half to a coat or labels light trousers as legs.
    if (
      layout?.hasHead &&
      layout.top?.maxY > 0.78 &&
      !layout.bottom &&
      layout.leg &&
      !isolated
    ) {
      const alt = await parse(image, true).catch(() => null);
      if (alt?.full && alt.bottom.pixels > 380 && alt.bottom.minY > 0.38)
        layout = alt;
    }
    const portrait =
      layout?.human &&
      layout.list.length &&
      (!isolated || (layout.hasHead && layout.full));
    let regions = portrait ? layout.list : [];
    const productBottom =
      whole.category === "Bottom" &&
      !(layout?.hasHead && layout?.full && layout?.human);
    // In waist-down photos, the model may mistake a cut-off waistband for a shirt
    // or the gap between pant legs for a face. Trust the isolated product shape.
    if (productBottom) {
      const trouser = layout?.list.find(
        (x) => x.kind === "pants" || x.kind === "skirt",
      );
      if (
        layout?.bottom?.pixels > 385 &&
        (layout?.hasLeg || layout?.foot || !flat.length)
      ) {
        regions = [
          {
            ...layout.bottom,
            kind: trouser?.kind || "pants",
            lengthFit:
              trouser?.lengthFit ||
              photoLength(layout.bottom, layout.leg, layout.foot),
          },
        ];
      } else regions = [];
    }
    if (single && regions.length > 1)
      regions = [regions.reduce((a, b) => (a.pixels > b.pixels ? a : b))];
    if (!regions.length) {
      const separate =
        flat.length > 1 &&
        !single &&
        flat.every((p) => p.w < 0.89 && p.h < 0.95) &&
        flat.reduce((a, b) => a + b.pixels, 0) > N * N * 0.08;
      if (
        separate &&
        !(
          whole.category === "Shoes" &&
          flat.length === 2 &&
          whole.margin > 0.022
        )
      ) {
        for (const part of flat) {
          const e = await embedRegion(image, rect(part, 0.12)),
            cl = classify(e);
          if (cl.score > 0.215) regions.push({ ...part, embedding: e });
        }
        if (
          regions.length < 2 ||
          regions.every((p) => classify(p.embedding).category === "Shoes")
        )
          regions = [];
      }
      if (!regions.length) {
        const area = flat.length
          ? merge(flat)
          : await foreground(image).catch(() => null);
        regions = [{ ...(area || all), embedding: view }];
      }
    }
    const items = [];
    for (const part of regions) {
      const embedding =
        part.embedding || (await embedRegion(image, rect(part, 0.055)));
      const cls = refine(classify(embedding), part, whole);
      if (
        part.kind === "pants" &&
        /capri/.test(whole.subCategory) &&
        productBottom &&
        part.lengthFit !== "Full"
      ) {
        cls.subCategory = whole.subCategory;
        part.lengthFit = "Capri";
      }
      if (
        part.kind === "pants" &&
        part.lengthFit === "Full" &&
        /capri/.test(cls.subCategory)
      )
        cls.subCategory = "trousers";

      if (part.kind === "bag" && cls.catMap.Accessory.subScore < 0.225)
        continue;
      const { sleeveAccent, ...dyes } = measured(image, part, cls, embedding);
      if (
        cls.category === "Outerwear" &&
        sleeveAccent &&
        cls.catMap.Outerwear.list.find((x) => x.name === "varsity jacket")
          .score >
          cls.catMap.Outerwear.subScore - 0.014
      ) {
        cls.subCategory = "varsity jacket";
        cls.pattern = "Solid";
      }
      // Partial legs under an occlusion give weak evidence about length or fabric.
      if (
        part.kind === "pants" &&
        !part.lengthFit &&
        !layout?.foot &&
        !productBottom &&
        part.maxY > 0.91
      ) {
        cls.subCategory = "trousers";
        cls.margin = 0;
      }
      if (part.kind === "shoes" && part.pixels < 340) cls.margin = 0;

      if (cls.category === "Shoes" || cls.category === "Accessory") {
        const detail = Object.fromEntries(
          labels.details.map(([key, v]) => [
            key,
            dotUnit(v, embedding.v, embedding.vNorm),
          ]),
        );
        if (cls.category === "Shoes") {
          const laceEvidence = detail.lace - Math.max(detail.open, detail.slip);
          if (
            !part.kind &&
            /sandals|flip flops|slides/.test(cls.subCategory) &&
            laceEvidence > 0.002 &&
            detail.lace > 0.235
          ) {
            cls.subCategory = "lace-up shoes";
            cls.margin = 0;
          }
          if (part.kind === "shoes" && part.pixels < 340) {
            const context = Object.fromEntries(
              labels.details.map(([key, v]) => [
                key,
                dotUnit(v, view.v, view.vNorm),
              ]),
            );
            if (context.lace > Math.max(context.open, context.slip) + 0.006)
              cls.subCategory = "sneakers";
          }
        } else if (
          /bag/.test(cls.subCategory) &&
          !/backpack/.test(cls.subCategory)
        ) {
          const diff = detail.crossbody - detail.handles;
          if (diff > 0.008) cls.subCategory = "side bag";
          else if (diff < -0.01 && /shoulder|side/.test(cls.subCategory))
            cls.subCategory = "handbag";
          if (Math.abs(diff) < 0.008) cls.margin = 0;
        }
      }
      const crop =
        regions.length > 1
          ? await cropDataUrl(
              image,
              embedding.sx,
              embedding.sy,
              embedding.sw,
              embedding.sh,
            )
          : input.thumbnail || photo;
      const record = buildGarmentRecord(cls, dyes, crop);
      if (
        part.lengthFit &&
        (record.category === "Bottom" || /dress|gown/.test(record.subCategory))
      )
        record.lengthFit = part.lengthFit;
      if (!part.lengthFit && /capri/.test(cls.subCategory))
        record.lengthFit = "Capri";
      if (
        part.sleeveFit &&
        cls.category === "Top" &&
        !/sweater|sweatshirt|hoodie|long sleeve|kurta/.test(cls.subCategory) &&
        !(
          part.sleeveFit === "Sleeveless" &&
          !/tank|dress|sleeveless/.test(cls.subCategory)
        )
      )
        record.sleeveFit = part.sleeveFit;
      record.observedCategory = record.category;

      record.panel = await capture(image, part, cls);
      record.observedType = record.subCategory;
      record.observedPattern = record.pattern;
      record.uncertain ||= !layout || cls.score < 0.232;
      items.push(fillDetails(record));
    }
    if (!items.length) throw Error("Empty clothing mask");
    const payload = { items };
    if (memo.size >= 6) memo.delete(memo.keys().next().value);
    memo.set(key, payload);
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
