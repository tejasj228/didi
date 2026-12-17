import * as T from "three";
import { palette } from "./engine";
import { colorHex, garmentText } from "./garment";

const fibers = new Map();
function fabric(p) {
  const text = garmentText(p);
  if (/jean|denim/.test(text)) return "denim";
  if (/knit|sweater|polo|cardigan|beanie/.test(text)) return "knit";
  if (/leather|bag|belt|loafer|boot|lace-up/.test(text)) return "leather";
  if (/sneaker|running|jersey/.test(text)) return "mesh";
  return "cotton";
}
// A periodic thread height map in material space, independent of the photo.
export function grain(kind) {
  if (fibers.has(kind)) return fibers.get(kind);
  const data = new Uint8Array(256 * 256);
  let seed = 74;
  for (let i = 0; i < data.length; i++) {
    const x = i % 256,
      y = i >> 8;
    seed = (1664525 * seed + 1013904223) >>> 0;
    const noise = seed / 4294967296 - 0.5;
    const a = (Math.PI * x) / 4,
      b = (Math.PI * y) / 4;
    const q =
      kind === "denim"
        ? Math.sin((a + b) * 0.5) * 0.73 + Math.cos(a * 2) * 0.18
        : kind === "knit"
          ? Math.sin(a * 0.5 + Math.sin(b * 0.5) * 0.6) * 0.67 +
            Math.cos(b) * 0.24
          : kind === "leather"
            ? noise * 0.82 + Math.sin(b * 0.25 + Math.sin(a * 0.5)) * 0.12
            : kind === "mesh"
              ? Math.cos(a) * Math.cos(b)
              : Math.cos(a) * Math.sin(b) * 0.7 + Math.sin(a + b) * 0.23;
    data[i] = 128 + Math.round(q * 88 + noise * 27);
  }
  const bump = new T.DataTexture(data, 256, 256, T.RedFormat);
  bump.wrapS = bump.wrapT = T.RepeatWrapping;
  bump.generateMipmaps = true;
  bump.minFilter = T.LinearMipmapLinearFilter;
  bump.magFilter = T.LinearFilter;
  bump.needsUpdate = true;
  bump.repeat.set(kind === "knit" ? 3 : 6, kind === "knit" ? 2 : 4);
  fibers.set(kind, bump);
  return bump;
}
export function trimColor(p, defaultColor) {
  if (p.secondaryRGB && p.secondaryColor === p.detectedSecondary)
    return "rgb(" + p.secondaryRGB.join(",") + ")";
  return palette[p.secondaryColor]?.hex || defaultColor;
}
function weave(ctx, p, base, sz, role) {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, sz, sz);
  const contrast = trimColor(
    p,
    p.colorName === "White" ? "#292D39" : "#E8E3DA",
  );
  ctx.save();
  ctx.scale(sz / 1024, sz / 1024);
  if (p.pattern === "Checked" || p.pattern === "Striped") {
    ctx.fillStyle = contrast;
    ctx.globalAlpha = p.pattern === "Checked" ? 0.45 : 1;
    for (let y = 12; y < 1024; y += 72) ctx.fillRect(0, y, 1024, 26);
    if (p.pattern === "Checked") {
      for (let x = 0; x < 1024; x += 32) ctx.fillRect(x, 0, 12, 1024);
      ctx.fillStyle = "#191920";
      for (let i = 0; i < 1024; i += 32) ctx.fillRect(i + 19, 0, 2, 1024);
      for (let i = 0; i < 1024; i += 72) ctx.fillRect(0, i + 48, 1024, 4);
    }
  }
  ctx.restore();
  if (
    role === "bottom" &&
    /denim|jean|cargo|trousers|capri/.test(garmentText(p))
  ) {
    ctx.strokeStyle = /denim|jean/.test(garmentText(p))
      ? "rgba(224,190,120,.58)"
      : "rgba(20,15,20,.3)";
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.5;
    for (const x of [0.25, 0.75])
      for (const d of [-3, 3]) {
        ctx.beginPath();
        ctx.moveTo(sz * x + d, 0);
        ctx.lineTo(sz * x + d, sz);
        ctx.stroke();
      }
  }
}
// Front UVs follow sin(theta) rather than stretching an entire background around a cylinder.
// The backs and unseen surfaces keep the sampled dye and weave.
function projectFront(ctx, img, role, options) {
  const sz = ctx.canvas.width;
  const gap = options.gap || 0,
    leg = options.leg;
  const panel = role === "top" || role === "outer";
  const [x, y, w, h] = leg
    ? [leg < 0 ? 0.085 : 0.535, 0.239, 0.38, 0.757]
    : role === "rise"
      ? [0.065, 0.018, 0.87, 0.263]
      : panel
        ? [0.175, 0.035, 0.65, 0.942]
        : [0, 0.01, 1, 0.98];
  const input = document.createElement("canvas");
  input.width = sz;
  input.height = sz;
  const aux = input.getContext("2d", { willReadFrequently: true });
  aux.drawImage(
    img,
    img.width * x,
    img.height * y,
    img.width * w,
    img.height * h,
    0,
    0,
    sz,
    sz,
  );
  const src = aux.getImageData(0, 0, sz, sz).data,
    buffer = ctx.getImageData(0, 0, sz, sz),
    dst = buffer.data;
  for (let i = 0; i < sz; i++) {
    const u = (i + 0.5) / sz;
    const a = gap ? gap + u * (2 * Math.PI - 2 * gap) : (u - 0.5) * 2 * Math.PI;
    const cos = Math.cos(a);
    if (cos <= 0) continue;
    const sx = Math.floor((0.5 + 0.4999 * Math.sin(a)) * sz);
    const fade = Math.min(1, cos * 3.3);
    for (let j = 0; j < sz; j++) {
      const si = (j * sz + sx) * 4,
        di = (j * sz + i) * 4;
      const weight =
        (src[si + 3] / 255) * fade * Math.min(1, j / 15, (sz - j) / 15);
      for (let k = 0; k < 3; k++)
        dst[di + k] = Math.round(
          dst[di + k] * (1 - weight) + src[si + k] * weight,
        );
    }
  }
  ctx.putImageData(buffer, 0, 0);
}
export function createGarmentMaterial(
  p,
  role,
  draw,
  disposables,
  options = {},
) {
  const kind = fabric(p);
  const base = options.overrideColor || colorHex(p, palette);
  const solid = options.overrideColor || options.solidOnly;
  const mat = new T.MeshPhysicalMaterial({
    color: solid ? base : "#FFFFFF",
    roughness: kind === "leather" ? 0.54 : 0.79,
    sheen: kind === "leather" ? 0.09 : 0.19,
    sheenRoughness: 0.84,
    sheenColor: new T.Color(base).lerp(new T.Color("#ffffff"), 0.12),
    bumpMap: grain(kind),
    bumpScale: kind === "knit" ? 0.0025 : 0.0012,
    side: T.DoubleSide,
  });
  disposables.add(mat);
  if (solid) return mat;
  const hasFront =
    !p.customColor &&
    p.panel &&
    !options.swatchOnly &&
    p.detectedColor === p.colorName &&
    p.observedPattern === p.pattern &&
    p.detectedSecondary === p.secondaryColor &&
    p.observedCategory === p.category;
  const c = document.createElement("canvas");
  c.width = c.height = hasFront ? 1024 : 512;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  weave(ctx, p, base, c.width, role);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = T.RepeatWrapping;
  tex.anisotropy = 8;
  mat.map = tex;
  disposables.add(tex);
  if (hasFront) {
    let active = true;
    const img = new Image();
    img.onload = () => {
      if (active && img.width >= 98 && img.height >= 100) {
        projectFront(ctx, img, role, options);
        tex.needsUpdate = true;
        draw();
      }
    };
    img.src = p.panel;
    disposables.add({
      dispose() {
        active = false;
        img.onload = null;
      },
    });
  }
  return mat;
}
