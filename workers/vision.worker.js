import labels from "../labels.json";
import quantize from "@lokesh.dhakar/quantize";
import { colors, palette } from "../lib/engine.js";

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

const rgb = (k) =>
  palette[k].hex
    .slice(1)
    .match(/../g)
    .map((x) => parseInt(x, 16));

const dist = (x, y) => x.reduce((s, v, i) => s + (v - y[i]) ** 2, 0);

function nearest(c) {
  const [r, g, b] = c;
  if (Math.max(...c) - Math.min(...c) < 26)
    return r < 53 ? "Black" : r > 222 ? "White" : "Grey";
  if (b > r + 24 && b > g + 7 && g >= r - 6) return b < 115 ? "Navy" : "Blue";
  return colors.reduce((a, b) => (dist(rgb(a), c) < dist(rgb(b), c) ? a : b));
}

function fabric(ctx) {
  const data = ctx.getImageData(0, 0, 224, 224).data;
  function pixel(x, y) {
    const i = (y * 224 + x) * 4;
    return [data[i], data[i + 1], data[i + 2]];
  }
  const corners = [pixel(5, 5), pixel(218, 5), pixel(5, 218), pixel(218, 218)];
  const bg = corners.find(
    (c) => corners.filter((d) => dist(d, c) < 1600).length >= 3,
  );
  let pixels = [],
    minX = 224,
    maxX = 0,
    minY = 224,
    maxY = 0;
  for (let y = 3; y < 221; y += 2)
    for (let x = 3; x < 221; x += 2) {
      const c = pixel(x, y);
      if (bg && dist(bg, c) < 1400) continue;
      minX = Math.min(x, minX);
      maxX = Math.max(x, maxX);
      minY = Math.min(y, minY);
      maxY = Math.max(y, maxY);
      if (x > 44 && x < 180 && y > 44 && y < 180) pixels.push(c);
    }
  if (pixels.length < 250) {
    pixels = [];
    for (let y = 60; y < 164; y += 2)
      for (let x = 66; x < 158; x += 2) pixels.push(pixel(x, y));
    minX = minY = 0;
    maxX = maxY = 224;
  }
  const bins = quantize(pixels, 5)?.palette() || [pixels[0]];
  const weights = bins.map(() => 0);
  for (const c of pixels) {
    let best = 0;
    for (let i = 1; i < bins.length; i++)
      if (dist(bins[i], c) < dist(bins[best], c)) best = i;
    weights[best]++;
  }
  const order = weights
    .map((_, i) => i)
    .sort((a, b) => weights[b] - weights[a]);
  const main = bins[order[0]],
    other = order.find(
      (i) => weights[i] > 0.14 * pixels.length && dist(main, bins[i]) > 6000,
    );
  return {
    colorName: nearest(main),
    detectedColor: nearest(main),
    secondaryColor: other === undefined ? "" : nearest(bins[other]),
    fabricRGB: main,
    bounds: [minX, minY, maxX, maxY].map((v) => v / 224),
  };
}

async function detect(photo) {
  if (memo.has(photo)) return memo.get(photo);
  const image = await createImageBitmap(await (await fetch(photo)).blob());
  const ctx = new OffscreenCanvas(224, 224).getContext("2d", {
    willReadFrequently: true,
  });
  ctx.drawImage(image, 0, 0, 224, 224);
  const scale = 224 / Math.max(image.width, image.height);
  const c = new OffscreenCanvas(224, 224).getContext("2d");
  c.fillStyle = "white";
  c.fillRect(0, 0, 224, 224);
  c.drawImage(
    image,
    (224 - image.width * scale) / 2,
    (224 - image.height * scale) / 2,
    image.width * scale,
    image.height * scale,
  );
  image.close();
  const d = c.getImageData(0, 0, 224, 224).data,
    n = 224 * 224,
    pixels = new Float32Array(n * 3);
  for (let channel = 0; channel < 3; channel++)
    for (let i = 0; i < n; i++)
      pixels[channel * n + i] =
        (d[4 * i + channel] / 255 -
          [0.48145466, 0.4578275, 0.40821073][channel]) /
        [0.26862954, 0.26130258, 0.27577711][channel];
  const ort = await getOrt();
  session ??= await ort.InferenceSession.create("/assets/clip.onnx", {
    executionProviders: ["wasm"],
  });
  const output = await session.run({
    pixel_values: new ort.Tensor("float32", pixels, [1, 3, 224, 224]),
  });
  const v = output.image_embeds.data;
  const ranked = labels
    .map(([cat, name, e]) => [
      cat,
      name,
      e.reduce((s, x, i) => s + x * v[i], 0) / Math.hypot(...v),
    ])
    .sort((a, b) => b[2] - a[2]);
  const [category, subCategory, score] = ranked[0];
  const uncertain =
    score < 0.2 || score - ranked.find((x) => x[0] !== category)[2] < 0.015;
  const extracted = fabric(ctx);
  const formal = /blazer|loafers|heels|trousers|button down|blouse/.test(
      subCategory,
    ),
    sport = /joggers|leggings|shorts|tank top|sneakers/.test(subCategory);
  const result = {
    category,
    subCategory,
    ...extracted,
    name: extracted.colorName + " " + subCategory,
    uncertain,
    formality: formal ? 3 : sport ? 1 : 2,
    warmth: /coat|sweater|hoodie|jacket/.test(subCategory)
      ? 3
      : /shorts|tank|crop|T-shirt|sandals/.test(subCategory)
        ? 1
        : 2,
    occasions: formal
      ? ["Smart Casual", "Work", "Date Night"]
      : sport
        ? ["Casual", "Athleisure"]
        : ["Casual", "Smart Casual"],
  };
  if (memo.size >= 50) memo.delete(memo.keys().next().value);
  memo.set(photo, result);
  return result;
}

self.onmessage = async ({ data }) => {
  try {
    self.postMessage(await detect(data));
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
