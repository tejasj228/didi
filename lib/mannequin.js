import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { palette } from "./engine";

// ---------------------------------------------------------------------------
// Utility math helpers
// ---------------------------------------------------------------------------
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

// Damped Catmull-Rom interpolation across ordered [y, ...vals] control stations
function sampleStations(stations, y) {
  const n = stations.length;
  if (y <= stations[0][0]) return stations[0].slice(1);
  if (y >= stations[n - 1][0]) return stations[n - 1].slice(1);
  let i = 0;
  while (i < n - 2 && stations[i + 1][0] < y) i++;
  const p0 = stations[Math.max(0, i - 1)];
  const p1 = stations[i];
  const p2 = stations[Math.min(n - 1, i + 1)];
  const p3 = stations[Math.min(n - 1, i + 2)];
  const span = p2[0] - p1[0] || 1e-6;
  const t = clamp((y - p1[0]) / span, 0, 1);
  const t2 = t * t;
  const t3 = t2 * t;
  const out = [];
  for (let k = 1; k < p1.length; k++) {
    const v0 = p0[k],
      v1 = p1[k],
      v2 = p2[k],
      v3 = p3[k];
    const m1 = 0.5 * (v2 - v0);
    const m2 = 0.5 * (v3 - v1);
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    out.push(h00 * v1 + h10 * m1 + h01 * v2 + h11 * m2);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Anatomical Mannequin Surface Definitions (height ~1.80m, standing at y = 0)
// ---------------------------------------------------------------------------
// Strict radial layering clearances prevent any garment-to-garment z-fighting:
// Body = 0.000 | Bottom = 0.013..0.016 | Top = 0.025 | Outerwear = 0.044 | Accessory = 0.052
const LAYER = {
  bottom: 0.013,
  waistband: 0.0155,
  top: 0.024,
  topUnderOuter: 0.022,
  outer: 0.042,
};

// [y, halfW, depthFront, depthBack, zShift, chestSculpt, shoulderSquare]
const TORSO_STATIONS = [
  [0.775, 0.162, 0.092, 0.11, -0.005, 0.0, 0.0],
  [0.835, 0.178, 0.102, 0.126, -0.007, 0.0, 0.0],
  [0.9, 0.18, 0.103, 0.123, -0.005, 0.0, 0.0],
  [0.97, 0.162, 0.097, 0.107, -0.002, 0.0, 0.0],
  [1.06, 0.136, 0.091, 0.094, 0.003, 0.0, 0.0],
  [1.16, 0.153, 0.104, 0.101, 0.005, 0.28, 0.06],
  [1.27, 0.176, 0.12, 0.111, 0.002, 0.82, 0.2],
  [1.36, 0.194, 0.114, 0.109, -0.002, 0.55, 0.44],
  [1.425, 0.202, 0.088, 0.09, -0.006, 0.12, 0.6],
  [1.462, 0.142, 0.07, 0.072, -0.006, 0.0, 0.28],
  [1.495, 0.064, 0.058, 0.06, -0.003, 0.0, 0.0],
];

// Evaluate torso point at height y and angle a (0 = +Z front, +PI/2 = +X left, PI = -Z back)
export function sampleTorso(y, a, easeW = 0, easeD = 0) {
  const [hw, df, db, zc, chest, sq] = sampleStations(TORSO_STATIONS, y);
  const s = Math.sin(a);
  const c = Math.cos(a);
  const baseD = 0.5 * (df + db) + 0.5 * (df - db) * c;

  let sx = s,
    cz = c;
  if (sq > 0.01) {
    const p = 1 - sq * 0.11;
    sx = Math.sign(s) * Math.pow(Math.abs(s), p);
    cz = Math.sign(c) * Math.pow(Math.abs(c), p);
  }

  const frontMask = Math.max(0, c);
  const chestMod =
    chest *
    0.011 *
    frontMask *
    frontMask *
    (1 - 0.52 * Math.exp(-Math.pow(s / 0.24, 2)));

  const backMask = Math.max(0, -c);
  const spineGroove =
    -0.006 *
    Math.pow(backMask, 4) *
    Math.exp(-Math.pow(s / 0.26, 2)) *
    smoothstep(0.84, 1.0, y) *
    smoothstep(1.44, 1.32, y);

  const w = hw + easeW;
  const d = baseD + easeD + chestMod + spineGroove;

  return {
    x: sx * w,
    y,
    z: zc + cz * d,
    w,
    d,
    zc,
  };
}

// Leg centerline + radii: [y, rX, rZ, centerX (positive side), centerZ]
const LEG_STATIONS = [
  [0.06, 0.036, 0.043, 0.104, -0.006],
  [0.125, 0.037, 0.042, 0.104, -0.009],
  [0.24, 0.051, 0.055, 0.103, -0.014],
  [0.345, 0.06, 0.065, 0.101, -0.013],
  [0.45, 0.053, 0.056, 0.098, 0.004],
  [0.53, 0.059, 0.064, 0.097, 0.009],
  [0.655, 0.077, 0.083, 0.094, 0.005],
  [0.77, 0.087, 0.094, 0.09, -0.002],
  [0.855, 0.085, 0.092, 0.086, -0.005],
];

// Relaxed fashion-mannequin arm centerline with subtle natural elbow bend
function createArmCurve(side) {
  return new T.CatmullRomCurve3([
    new T.Vector3(side * 0.148, 1.404, -0.008), // deeply anchored inside shoulder
    new T.Vector3(side * 0.205, 1.36, -0.009), // deltoid outer
    new T.Vector3(side * 0.232, 1.225, -0.014), // mid bicep
    new T.Vector3(side * 0.244, 1.085, -0.022), // elbow
    new T.Vector3(side * 0.252, 0.945, 0.014), // mid forearm
    new T.Vector3(side * 0.245, 0.812, 0.046), // wrist
  ]);
}

// Arm anatomical radius along t in [0..1]
const ARM_RADII = [
  [0.0, 0.048, 0.052],
  [0.16, 0.056, 0.06],
  [0.34, 0.05, 0.052],
  [0.52, 0.044, 0.046],
  [0.72, 0.043, 0.045],
  [0.9, 0.032, 0.034],
  [1.0, 0.028, 0.03],
];

// ---------------------------------------------------------------------------
// Procedural Fabric & Texture Engine
// ---------------------------------------------------------------------------
const bumpCache = new Map();

function getFabricBump(kind = "cotton") {
  if (bumpCache.has(kind)) return bumpCache.get(kind);
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, 256, 256);

  if (kind === "denim") {
    for (let y = 0; y < 256; y += 2) {
      for (let x = 0; x < 256; x += 2) {
        const diag = (x + y) % 8 < 4 ? 148 : 110;
        const jitter = ((x * 37 + y * 17) % 15) - 7;
        const v = clamp(diag + jitter, 80, 180);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(x, y, 2, 2);
      }
    }
  } else if (kind === "knit") {
    for (let x = 0; x < 256; x += 4) {
      const v = x % 8 === 0 ? 168 : 96;
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, 0, 3, 256);
    }
  } else if (kind === "leather") {
    for (let i = 0; i < 2400; i++) {
      const x = (i * 73) % 256;
      const y = (i * 139) % 256;
      const v = 112 + (i % 34);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, y, 3, 3);
    }
  } else {
    for (let y = 0; y < 256; y += 2) {
      ctx.fillStyle = y % 4 === 0 ? "rgba(255,255,255,0.11)" : "rgba(0,0,0,0.09)";
      ctx.fillRect(0, y, 256, 1);
    }
    for (let x = 0; x < 256; x += 2) {
      ctx.fillStyle = x % 4 === 0 ? "rgba(255,255,255,0.09)" : "rgba(0,0,0,0.07)";
      ctx.fillRect(x, 0, 1, 256);
    }
  }

  const tex = new T.CanvasTexture(c);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.repeat.set(kind === "knit" ? 5 : 4, kind === "knit" ? 5 : 4);
  bumpCache.set(kind, tex);
  return tex;
}

function getBaseColorHex(p) {
  if (p?.fabricRGB && (!p.detectedColor || p.detectedColor === p.colorName)) {
    return `rgb(${p.fabricRGB.join(",")})`;
  }
  return palette[p?.colorName]?.hex || "#DDD4EA";
}

function fabricKindOf(p) {
  const txt = [p?.subCategory, p?.name].join(" ").toLowerCase();
  if (/jean|denim/.test(txt)) return "denim";
  if (/knit|sweater|polo|cardigan/.test(txt)) return "knit";
  if (/leather|bag|tote|belt|loafer|boot/.test(txt)) return "leather";
  return "cotton";
}

// Drawn with 0.52 horizontal pre-compensation so it renders perfectly round on cylindrical torso UVs
function drawSunnyDaisy(ctx, cx, cy, r) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(0.52, 1);
  ctx.lineWidth = 4.5;
  ctx.strokeStyle = "#1E1338";
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 4);
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.72, r * 0.34, r * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = "#FFDA56";
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.52, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#1E1338";
  ctx.beginPath();
  ctx.ellipse(-r * 0.16, -r * 0.08, r * 0.06, r * 0.11, 0, 0, Math.PI * 2);
  ctx.ellipse(r * 0.16, -r * 0.08, r * 0.06, r * 0.11, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, r * 0.04, r * 0.22, 0.2, Math.PI - 0.2);
  ctx.stroke();
  ctx.restore();
}

function makeProceduralFabricTexture(p, role, opts = {}) {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const ctx = c.getContext("2d");
  const base = getBaseColorHex(p);
  const txt = [p?.subCategory, p?.name].join(" ").toLowerCase();
  const kind = fabricKindOf(p);

  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);

  // Subtle woven grain shading
  if (kind === "denim") {
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 1;
    for (let i = -512; i < 1024; i += 6) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 512, 512);
      ctx.stroke();
    }
    if (role === "bottom") {
      const grad = ctx.createRadialGradient(256, 260, 20, 256, 260, 175);
      grad.addColorStop(0, "rgba(255,255,255,0.12)");
      grad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 512, 512);
    }
  } else if (kind === "knit") {
    ctx.fillStyle = "rgba(30,19,56,0.06)";
    for (let x = 0; x < 512; x += 8) ctx.fillRect(x, 0, 3, 512);
  }

  // Yarn-dyed stripes
  if (p?.pattern === "Striped") {
    const stripeColor =
      p.colorName === "White" || p.colorName === "Cream" ? "#5B32D6" : "#FFFFFF";
    ctx.fillStyle = stripeColor;
    for (let y = 26; y < 512; y += 44) {
      ctx.fillRect(0, y, 512, 15);
    }
  }

  // Sunny tee graphic printed cleanly on front center (torso only, never sleeves!)
  if (
    role === "top" &&
    !opts.swatchOnly &&
    !p?.photo &&
    /sunny|tee/i.test(txt) &&
    p?.pattern !== "Striped"
  ) {
    drawSunnyDaisy(ctx, 256, 210, 56);
  }

  // Varsity chest patch on upper left chest (torso only, never sleeves!)
  if (role === "outer" && !opts.swatchOnly && !p?.photo && /varsity/i.test(txt)) {
    ctx.save();
    ctx.translate(316, 178);
    ctx.scale(0.58, 1);
    ctx.fillStyle = "#FFDA56";
    ctx.strokeStyle = "#1E1338";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#1E1338";
    ctx.font = "900 32px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("A", 0, 2);
    ctx.restore();
  }

  // Subtle stitch detailing for bottoms
  if (role === "bottom" && /jean|cargo|trouser/i.test(txt)) {
    ctx.strokeStyle = /jean/i.test(txt)
      ? "rgba(235, 190, 110, 0.55)"
      : "rgba(30, 19, 56, 0.16)";
    ctx.setLineDash([7, 5]);
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(128, 0);
    ctx.lineTo(128, 512);
    ctx.moveTo(384, 0);
    ctx.lineTo(384, 512);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = T.RepeatWrapping;
  tex.wrapT = T.ClampToEdgeWrapping;
  return tex;
}

function createGarmentMaterial(p, role, draw, disposables, opts = {}) {
  const kind = fabricKindOf(p);
  const bumpMap = getFabricBump(kind);
  const baseColor = new T.Color(opts.overrideColor || getBaseColorHex(p));
  // Tinted sheen keeps colors deep and saturated instead of chalky pastel
  const sheenColor = baseColor.clone().lerp(new T.Color("#FFFFFF"), 0.25);

  const mat = new T.MeshPhysicalMaterial({
    color: opts.overrideColor ? baseColor : new T.Color("#FFFFFF"),
    roughness: kind === "leather" ? 0.42 : kind === "knit" ? 0.88 : 0.82,
    metalness: kind === "leather" ? 0.08 : 0.0,
    sheen: kind === "leather" ? 0.12 : 0.22,
    sheenRoughness: 0.78,
    sheenColor,
    bumpMap,
    bumpScale: kind === "knit" ? 0.008 : kind === "denim" ? 0.005 : 0.003,
    side: T.DoubleSide,
  });

  if (opts.overrideColor) {
    disposables.add(mat);
    return mat;
  }

  const procTex = makeProceduralFabricTexture(p, role, opts);
  mat.map = procTex;
  disposables.add(procTex);
  disposables.add(mat);

  if (
    p?.photo &&
    !opts.solidOnly &&
    (!p.detectedColor || p.detectedColor === p.colorName)
  ) {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = c.height = 512;
      const ctx = c.getContext("2d");

      const tmp = document.createElement("canvas");
      tmp.width = tmp.height = 256;
      const tctx = tmp.getContext("2d");
      const [bl, bt, br, bb] = p.bounds || [0.08, 0.08, 0.92, 0.92];
      const bw = Math.max(0.2, br - bl);
      const bh = Math.max(0.2, bb - bt);

      tctx.drawImage(
        img,
        (bl + 0.24 * bw) * img.width,
        (bt + 0.23 * bh) * img.height,
        0.52 * bw * img.width,
        0.52 * bh * img.height,
        0,
        0,
        256,
        256,
      );

      const fRGB = p.fabricRGB || [
        Math.round(baseColor.r * 255),
        Math.round(baseColor.g * 255),
        Math.round(baseColor.b * 255),
      ];
      const imgData = tctx.getImageData(0, 0, 256, 256);
      const d = imgData.data;

      const probe = document.createElement("canvas");
      probe.width = probe.height = 32;
      const pctx = probe.getContext("2d");
      pctx.drawImage(img, 0, 0, 32, 32);
      const pd = pctx.getImageData(0, 0, 32, 32).data;
      const bgSample = [pd[(2 * 32 + 2) * 4], pd[(2 * 32 + 2) * 4 + 1], pd[(2 * 32 + 2) * 4 + 2]];

      for (let i = 0; i < d.length; i += 4) {
        const px = (i / 4) % 256;
        const py = (i / 4) >> 8;
        const r = d[i],
          g = d[i + 1],
          b = d[i + 2];
        const diffFabric = Math.hypot(r - fRGB[0], g - fRGB[1], b - fRGB[2]);
        const diffBg = Math.hypot(
          r - bgSample[0],
          g - bgSample[1],
          b - bgSample[2],
        );
        const isSkin =
          role === "top" &&
          py < 96 &&
          r > b + 24 &&
          r > g + 10 &&
          diffFabric > 48;
        const isBrightBg = Math.min(r, g, b) > 195 && diffFabric > 110;
        const isCornerBg = diffBg < 34 && diffFabric > 65;
        const nearEdge = px < 22 || px > 234 || py < 22 || py > 234;
        if (isSkin || isBrightBg || isCornerBg || (nearEdge && diffFabric > 115)) {
          d[i] = fRGB[0];
          d[i + 1] = fRGB[1];
          d[i + 2] = fRGB[2];
        }
      }
      tctx.putImageData(imgData, 0, 0);

      // 4-way mirrored swatch tile for seamless wrap on back, sides & sleeves
      const sw = document.createElement("canvas");
      sw.width = sw.height = 160;
      const sctx = sw.getContext("2d");
      const sx = 64,
        sy = 72,
        ss = 128;
      sctx.drawImage(tmp, sx, sy, ss, ss, 0, 0, 80, 80);
      sctx.save();
      sctx.translate(160, 0);
      sctx.scale(-1, 1);
      sctx.drawImage(tmp, sx, sy, ss, ss, 0, 0, 80, 80);
      sctx.restore();
      sctx.save();
      sctx.translate(0, 160);
      sctx.scale(1, -1);
      sctx.drawImage(tmp, sx, sy, ss, ss, 0, 0, 80, 80);
      sctx.restore();
      sctx.save();
      sctx.translate(160, 160);
      sctx.scale(-1, -1);
      sctx.drawImage(tmp, sx, sy, ss, ss, 0, 0, 80, 80);
      sctx.restore();

      const pat = ctx.createPattern(sw, "repeat");
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, 512, 512);

      // Softly blend cleaned front panel onto the front UV zone
      if (!opts.swatchOnly) {
        const panel = document.createElement("canvas");
        panel.width = panel.height = 256;
        const flctx = panel.getContext("2d");
        flctx.drawImage(tmp, 0, 0, 256, 256);
        flctx.globalCompositeOperation = "destination-in";
        const mask = flctx.createRadialGradient(128, 128, 52, 128, 128, 126);
        mask.addColorStop(0, "rgba(0,0,0,1)");
        mask.addColorStop(0.75, "rgba(0,0,0,0.85)");
        mask.addColorStop(1, "rgba(0,0,0,0)");
        flctx.fillStyle = mask;
        flctx.fillRect(0, 0, 256, 256);
        ctx.drawImage(panel, 136, 56, 240, 384);
      }

      const photoTex = new T.CanvasTexture(c);
      photoTex.colorSpace = T.SRGBColorSpace;
      photoTex.wrapS = T.RepeatWrapping;
      photoTex.wrapT = T.ClampToEdgeWrapping;
      if (mat.map) mat.map.dispose();
      mat.map = photoTex;
      mat.color.set("#FFFFFF");
      mat.needsUpdate = true;
      disposables.add(photoTex);
      draw();
    };
    img.src = p.photo;
  }

  return mat;
}

// ---------------------------------------------------------------------------
// High-Resolution Geometry Builders
// ---------------------------------------------------------------------------
function buildRingMesh(
  rings,
  radialSegs,
  { openGap = 0, uOffset = 0.5, flipV = false } = {},
) {
  const vs = [];
  const uvs = [];
  const idx = [];
  const rowCount = rings.length;
  const stride = radialSegs + 1;

  for (let r = 0; r < rowCount; r++) {
    const row = rings[r];
    const vCoord = flipV
      ? 1 - r / Math.max(1, rowCount - 1)
      : r / Math.max(1, rowCount - 1);
    for (let i = 0; i <= radialSegs; i++) {
      const frac = i / radialSegs;
      const angle = openGap + (Math.PI * 2 - 2 * openGap) * frac;
      const pt = row(angle, frac);
      vs.push(pt.x, pt.y, pt.z);
      let u = uOffset + angle / (Math.PI * 2);
      if (openGap > 0) u = frac;
      uvs.push(u, vCoord);
      if (r > 0 && i > 0) {
        const k = r * stride + i;
        idx.push(k - stride - 1, k - stride, k, k - stride - 1, k, k - 1);
      }
    }
  }

  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(vs, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function buildCurvedTube(
  curve,
  tStart,
  tEnd,
  lengthSteps,
  radialSegs,
  radiusFn,
  { capStart = false, capEnd = false } = {},
) {
  const vs = [];
  const uvs = [];
  const idx = [];
  const stride = radialSegs + 1;

  const pts = [];
  const tangents = [];
  for (let r = 0; r <= lengthSteps; r++) {
    const t = lerp(tStart, tEnd, r / lengthSteps);
    pts.push(curve.getPoint(t));
    tangents.push(curve.getTangent(t).normalize());
  }

  const normals = [];
  const binormals = [];
  const ref = new T.Vector3(0, 0, 1);
  let n0 = ref.clone().addScaledVector(tangents[0], -ref.dot(tangents[0]));
  if (n0.lengthSq() < 1e-4) n0 = new T.Vector3(1, 0, 0);
  n0.normalize();
  normals.push(n0);
  binormals.push(new T.Vector3().crossVectors(tangents[0], n0).normalize());

  for (let r = 1; r <= lengthSteps; r++) {
    const prevT = tangents[r - 1];
    const currT = tangents[r];
    const axis = new T.Vector3().crossVectors(prevT, currT);
    const nextN = normals[r - 1].clone();
    if (axis.lengthSq() > 1e-10) {
      axis.normalize();
      const angle = Math.acos(clamp(prevT.dot(currT), -1, 1));
      nextN.applyAxisAngle(axis, angle);
    }
    nextN.addScaledVector(currT, -nextN.dot(currT)).normalize();
    normals.push(nextN);
    binormals.push(new T.Vector3().crossVectors(currT, nextN).normalize());
  }

  for (let r = 0; r <= lengthSteps; r++) {
    const fracL = r / lengthSteps;
    const t = lerp(tStart, tEnd, fracL);
    const p = pts[r];
    const N = normals[r];
    const B = binormals[r];
    const [rSide, rFront] = radiusFn(t, fracL);

    for (let i = 0; i <= radialSegs; i++) {
      const fracR = i / radialSegs;
      const a = fracR * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const x = p.x + N.x * (ca * rFront) + B.x * (sa * rSide);
      const y = p.y + N.y * (ca * rFront) + B.y * (sa * rSide);
      const z = p.z + N.z * (ca * rFront) + B.z * (sa * rSide);
      vs.push(x, y, z);
      uvs.push(fracR, 1 - fracL);

      if (r > 0 && i > 0) {
        const k = r * stride + i;
        idx.push(k - stride - 1, k, k - stride, k - stride - 1, k - 1, k);
      }
    }
  }

  if (capStart) {
    const centerIdx = vs.length / 3;
    vs.push(pts[0].x, pts[0].y, pts[0].z);
    uvs.push(0.5, 1);
    for (let i = 0; i < radialSegs; i++) idx.push(centerIdx, i + 1, i);
  }
  if (capEnd) {
    const centerIdx = vs.length / 3;
    const last = pts[lengthSteps];
    vs.push(last.x, last.y, last.z);
    uvs.push(0.5, 0);
    const base = lengthSteps * stride;
    for (let i = 0; i < radialSegs; i++)
      idx.push(centerIdx, base + i, base + i + 1);
  }

  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(vs, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------
// Sculpted Editorial Mannequin Body
// ---------------------------------------------------------------------------
function addMannequinBody(group, disposables) {
  // Warm bisque ceramic atelier finish with rich natural studio contrast
  const ceramic = new T.MeshPhysicalMaterial({
    color: "#E3D2BE",
    roughness: 0.56,
    metalness: 0.02,
    clearcoat: 0.12,
    clearcoatRoughness: 0.48,
  });
  const brass = new T.MeshStandardMaterial({
    color: "#CFA04E",
    roughness: 0.28,
    metalness: 0.85,
  });
  disposables.add(ceramic);
  disposables.add(brass);

  const add = (geo, mat = ceramic, cast = true) => {
    const m = new T.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    group.add(m);
    disposables.add(geo);
    return m;
  };

  // 1. Torso
  const torsoRows = [];
  for (let i = 0; i <= 40; i++) {
    const y = lerp(0.775, 1.495, i / 40);
    torsoRows.push((a) => sampleTorso(y, a, 0, 0));
  }
  add(buildRingMesh(torsoRows, 56));

  // Tucked pelvis base seated well inside the hip envelope so it never pokes through trousers
  const pelvisCap = add(new T.SphereGeometry(1, 28, 16), ceramic);
  pelvisCap.position.set(0, 0.825, -0.004);
  pelvisCap.scale.set(0.138, 0.042, 0.078);

  // 2. Sculpted Neck
  const neckStations = [
    [1.475, 0.072, 0.064, -0.003],
    [1.515, 0.056, 0.055, 0.0],
    [1.565, 0.052, 0.053, 0.004],
    [1.615, 0.057, 0.058, 0.008],
  ];
  const neckRows = [];
  for (let i = 0; i <= 16; i++) {
    const y = lerp(1.475, 1.615, i / 16);
    const [rx, rz, zc] = sampleStations(neckStations, y);
    neckRows.push((a) => ({
      x: Math.sin(a) * rx,
      y,
      z: zc + Math.cos(a) * rz,
    }));
  }
  add(buildRingMesh(neckRows, 40));

  // Delicate flush brushed-brass atelier collar seam ring
  const brassRing = add(new T.TorusGeometry(0.0545, 0.0032, 14, 48), brass, false);
  brassRing.rotation.x = Math.PI / 2 + 0.06;
  brassRing.position.set(0, 1.535, 0.002);

  // 3. Sculpted Atelier Head
  const headStations = [
    [1.585, 0.022, 0.024, 0.044, 0.0],
    [1.608, 0.054, 0.062, 0.028, 0.2],
    [1.648, 0.075, 0.088, 0.014, 0.55],
    [1.688, 0.084, 0.098, 0.006, 0.8],
    [1.728, 0.085, 0.102, -0.002, 0.25],
    [1.768, 0.073, 0.09, -0.006, 0.0],
    [1.798, 0.046, 0.058, -0.006, 0.0],
    [1.812, 0.003, 0.003, -0.006, 0.0],
  ];
  const headRows = [];
  for (let i = 0; i <= 26; i++) {
    const y = lerp(1.585, 1.812, i / 26);
    const [rx, rz, zc, face] = sampleStations(headStations, y);
    headRows.push((a) => {
      const s = Math.sin(a);
      const c = Math.cos(a);
      const noseBridge =
        face * 0.009 * Math.max(0, c) * Math.exp(-Math.pow(s / 0.16, 2));
      const cheek =
        face *
        0.004 *
        Math.max(0, c) *
        Math.exp(-Math.pow((Math.abs(s) - 0.55) / 0.22, 2));
      return {
        x: s * (rx + cheek),
        y,
        z: zc + c * (rz + noseBridge),
      };
    });
  }
  add(buildRingMesh(headRows, 48));

  for (const side of [-1, 1]) {
    const ear = add(new T.SphereGeometry(1, 18, 14), ceramic, false);
    ear.position.set(side * 0.082, 1.678, -0.006);
    ear.scale.set(0.011, 0.028, 0.018);
    ear.rotation.y = side * 0.22;
  }

  // 4. Legs + Feet + Bent Arms + Sculpted Hands
  for (const side of [-1, 1]) {
    const legRows = [];
    for (let i = 0; i <= 32; i++) {
      const y = lerp(0.055, 0.855, i / 32);
      const [rx, rz, cx, cz] = sampleStations(LEG_STATIONS, y);
      legRows.push((a) => ({
        x: side * cx + Math.sin(a) * rx,
        y,
        z: cz + Math.cos(a) * rz,
      }));
    }
    add(buildRingMesh(legRows, 36));

    const foot = add(new T.SphereGeometry(1, 24, 18), ceramic);
    foot.position.set(side * 0.104, 0.036, 0.042);
    foot.scale.set(0.044, 0.036, 0.112);

    const armCurve = createArmCurve(side);
    add(
      buildCurvedTube(
        armCurve,
        0,
        1,
        28,
        28,
        (t) => sampleStations(ARM_RADII, t),
        { capStart: true, capEnd: true },
      ),
    );

    const shoulder = add(new T.SphereGeometry(1, 22, 16), ceramic);
    shoulder.position.set(side * 0.184, 1.388, -0.008);
    shoulder.scale.set(0.054, 0.055, 0.059);

    // Sculpted atelier hand aligned cleanly to wrist tangent
    const wristPos = armCurve.getPoint(1);
    const wristTan = armCurve.getTangent(1).normalize();
    const handGroup = new T.Group();
    handGroup.position.copy(wristPos);
    handGroup.quaternion.setFromUnitVectors(
      new T.Vector3(0, -1, 0),
      wristTan,
    );
    handGroup.rotateY(side * 0.25);

    // Seamless sculptural wrist joint bridging forearm cleanly into palm
    const wristGeo = new T.SphereGeometry(1, 18, 14);
    const wristBall = new T.Mesh(wristGeo, ceramic);
    wristBall.scale.set(0.027, 0.028, 0.029);
    wristBall.castShadow = true;
    handGroup.add(wristBall);
    disposables.add(wristGeo);

    const palmGeo = new T.SphereGeometry(1, 22, 16);
    const palm = new T.Mesh(palmGeo, ceramic);
    palm.position.set(0, -0.04, 0.004);
    palm.scale.set(0.021, 0.054, 0.036);
    palm.castShadow = true;
    handGroup.add(palm);
    disposables.add(palmGeo);

    const fingerSpecs = [
      [-0.002, -0.101, 0.022, 0.007, 0.035, 0.0078, 0.14],
      [-0.003, -0.107, 0.007, 0.0072, 0.039, 0.008, 0.17],
      [-0.002, -0.102, -0.008, 0.0068, 0.036, 0.0076, 0.18],
      [0.0, -0.091, -0.021, 0.006, 0.028, 0.0068, 0.16],
    ];
    for (const [fx, fy, fz, sx, sy, sz, curl] of fingerSpecs) {
      const fg = new T.CapsuleGeometry(1, 2.2, 6, 12);
      const fm = new T.Mesh(fg, ceramic);
      fm.position.set(fx * side, fy, fz);
      fm.scale.set(sx, sy * 0.5, sz);
      fm.rotation.z = side * curl;
      fm.castShadow = true;
      handGroup.add(fm);
      disposables.add(fg);
    }
    const thumbGeo = new T.CapsuleGeometry(1, 1.8, 6, 12);
    const thumb = new T.Mesh(thumbGeo, ceramic);
    thumb.position.set(-side * 0.011, -0.058, 0.039);
    thumb.scale.set(0.0078, 0.02, 0.0082);
    thumb.rotation.x = -0.58;
    thumb.rotation.z = -side * 0.25;
    thumb.castShadow = true;
    handGroup.add(thumb);
    disposables.add(thumbGeo);

    group.add(handGroup);
  }
}

// ---------------------------------------------------------------------------
// Tailored Garment Builders
// ---------------------------------------------------------------------------
function addBottom(group, p, { isBoot, isDress }, draw, disposables) {
  if (!p || isDress) return;
  const txt = [p.subCategory, p.name].join(" ").toLowerCase();
  const isSkirt = /skirt/.test(txt);
  const isShorts = /short/.test(txt);
  const isLegging = /legging|tight/.test(txt);
  const isCargo = /cargo/.test(txt);
  const isJean = /jean|denim/.test(txt);
  const isWide = isCargo || /wide|palazzo|relaxed/.test(txt);

  const fabricMat = createGarmentMaterial(p, "bottom", draw, disposables);
  const solidTrimMat = createGarmentMaterial(p, "bottom", draw, disposables, {
    solidOnly: true,
  });
  const brassMat = new T.MeshStandardMaterial({
    color: "#D3A44B",
    roughness: 0.3,
    metalness: 0.82,
  });
  disposables.add(brassMat);

  const addMesh = (geo, mat = fabricMat) => {
    const m = new T.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    disposables.add(geo);
    return m;
  };

  if (isSkirt) {
    const hemY = /mini/.test(txt) ? 0.62 : /maxi/.test(txt) ? 0.22 : 0.48;
    const waistY = 1.015;
    const rows = [];
    for (let i = 0; i <= 28; i++) {
      const t = i / 28;
      const y = lerp(hemY, waistY, t);
      const flare = Math.pow(1 - t, 1.35);
      rows.push((a) => {
        const refY = Math.max(0.78, y);
        const base = sampleTorso(refY, a, LAYER.bottom, LAYER.bottom);
        const pleat = flare * 0.012 * Math.sin(14 * a);
        const extraX = flare * 0.082 + pleat;
        const extraZ = flare * 0.072 + pleat;
        return {
          x: base.x + Math.sin(a) * extraX,
          y,
          z: base.z + Math.cos(a) * extraZ,
        };
      });
    }
    addMesh(buildRingMesh(rows, 72));
  } else {
    // 1. Unified pelvis-to-crotch rise block strictly OUTSIDE the mannequin pelvis (zero skin bleed!)
    const waistY = 1.01;
    const crotchY = 0.745;
    const ease = isLegging ? 0.011 : isWide ? 0.018 : 0.014;

    const hipRows = [];
    for (let i = 0; i <= 22; i++) {
      const t = i / 22;
      const y = lerp(crotchY, waistY, t);
      const low = smoothstep(0.84, crotchY, y);
      hipRows.push((a) => {
        const s = Math.sin(a);
        const pt = sampleTorso(Math.max(0.775, y), a, ease, ease);
        // Smoothly taper below y = 0.775 into the rounded trouser rise gusset without dipping inside pelvis
        const under = smoothstep(0.785, crotchY, y);
        const midMask = Math.exp(-Math.pow(s / 0.34, 2));
        const zFactor = 1 - 0.16 * under * midMask;
        const sideEase = low * (isWide ? 0.014 : 0.008) * Math.abs(s);
        return {
          x: pt.x + Math.sign(s) * sideEase,
          y,
          z: pt.zc + (pt.z - pt.zc) * zFactor,
        };
      });
    }
    addMesh(buildRingMesh(hipRows, 64));

    // Seamless full-coverage trouser rise/gusset matching fabric color
    const gusset = addMesh(new T.SphereGeometry(1, 28, 18), solidTrimMat);
    gusset.position.set(0, 0.768, -0.004);
    gusset.scale.set(0.145, 0.056, 0.114);

    // 2. Smoothly joined pant legs meeting seamlessly at the upper thigh rise
    const hemY = isShorts ? 0.56 : isBoot ? 0.21 : 0.088;
    const legEase = isLegging ? 0.009 : isWide ? 0.028 : 0.019;

    for (const side of [-1, 1]) {
      const legRows = [];
      for (let i = 0; i <= 28; i++) {
        const t = i / 28;
        const y = lerp(hemY, 0.855, t);
        const [rx, rz, cx, cz] = sampleStations(LEG_STATIONS, y);
        const topBlend = smoothstep(0.78, 0.855, y);
        const belowKnee = smoothstep(0.55, hemY, y);
        const straightFloor = isLegging
          ? 0
          : isWide
            ? 0.086
            : isShorts
              ? 0.085
              : 0.074;
        const targetRX = Math.max(
          rx + legEase,
          lerp(rx + legEase, straightFloor, belowKnee),
        );
        const targetRZ = Math.max(
          rz + legEase,
          lerp(rz + legEase, straightFloor * 1.04, belowKnee),
        );
        const finalRX = targetRX * (1 - 0.07 * topBlend);
        const finalRZ = targetRZ * (1 - 0.06 * topBlend);
        // Inner thigh edge reaches midline x = 0 cleanly around the crotch rise
        const xCenter = side * lerp(cx, 0.082, topBlend);

        legRows.push((a) => {
          const drapeRipple = isLegging
            ? 0
            : 0.002 * belowKnee * Math.sin(7 * a + y * 5);
          return {
            x: xCenter + Math.sin(a) * (finalRX + drapeRipple),
            y,
            z: cz + Math.cos(a) * (finalRZ + drapeRipple),
          };
        });
      }
      addMesh(buildRingMesh(legRows, 44));

      // Clean stitched ankle/shorts hem cuff
      const [hrx, hrz, hcx, hcz] = sampleStations(LEG_STATIONS, hemY);
      const cuffRX = Math.max(
        hrx + legEase,
        isLegging ? hrx + 0.009 : isWide ? 0.086 : isShorts ? 0.085 : 0.074,
      );
      const cuffRZ = Math.max(
        hrz + legEase,
        isLegging ? hrz + 0.009 : isWide ? 0.09 : isShorts ? 0.088 : 0.077,
      );
      const cuffRows = [
        (a) => ({
          x: side * hcx + Math.sin(a) * (cuffRX + 0.003),
          y: hemY - 0.002,
          z: hcz + Math.cos(a) * (cuffRZ + 0.003),
        }),
        (a) => ({
          x: side * hcx + Math.sin(a) * (cuffRX + 0.0035),
          y: hemY + 0.018,
          z: hcz + Math.cos(a) * (cuffRZ + 0.0035),
        }),
      ];
      addMesh(buildRingMesh(cuffRows, 40), solidTrimMat);

      // Cargo bellows pockets on outer mid-thigh
      if (isCargo && !isShorts) {
        const pkt = addMesh(
          new RoundedBoxGeometry(0.022, 0.125, 0.095, 3, 0.008),
          solidTrimMat,
        );
        pkt.position.set(side * (0.095 + cuffRX + 0.004), 0.605, 0.008);
        pkt.rotation.z = side * -0.04;

        const flap = addMesh(
          new RoundedBoxGeometry(0.026, 0.036, 0.098, 3, 0.007),
          solidTrimMat,
        );
        flap.position.set(side * (0.095 + cuffRX + 0.006), 0.654, 0.008);
        flap.rotation.z = side * -0.04;
      }
    }
  }

  // Waistband stays strictly inside LAYER.waistband (0.0155) so untucked tops drape cleanly OVER it!
  const wbEase = isLegging ? 0.01 : LAYER.waistband;
  const wbRows = [
    (a) => sampleTorso(0.985, a, wbEase, wbEase),
    (a) => sampleTorso(1.018, a, wbEase + 0.001, wbEase + 0.001),
  ];
  addMesh(buildRingMesh(wbRows, 56), solidTrimMat);

  if (!isLegging) {
    const btnPos = sampleTorso(1.002, 0, wbEase + 0.002, wbEase + 0.002);
    const btn = addMesh(
      new T.CylinderGeometry(0.008, 0.008, 0.004, 18),
      isJean ? brassMat : solidTrimMat,
    );
    btn.rotation.x = Math.PI / 2;
    btn.position.set(btnPos.x, btnPos.y, btnPos.z + 0.001);
  }
}

function addTopOrOuter(
  group,
  p,
  { isCoat, hasOuter, isDress },
  draw,
  disposables,
) {
  if (!p) return;
  const txt = [p.subCategory, p.name].join(" ").toLowerCase();
  const isVarsity = isCoat && /varsity|bomber/.test(txt);
  const isTrench = isCoat && /trench|coat|overcoat/.test(txt);
  const isBlazer = isCoat && /blazer/.test(txt);
  const isHoodie = /hoodie/.test(txt);
  const isPoloOrShirt =
    !isCoat && /polo|button|shirt|blouse/.test(txt) && !/t-shirt|tee/.test(txt);
  const isTank = !isCoat && /tank|sleeveless|cami/.test(txt);
  const isCrop = !isCoat && /crop/.test(txt);
  const isLongSleeve =
    isCoat ||
    /sweater|hoodie|sweatshirt|button|blouse|cardigan|jacket|coat|long/.test(
      txt,
    );

  const fabricMat = createGarmentMaterial(
    p,
    isCoat ? "outer" : "top",
    draw,
    disposables,
  );
  const sleeveMat = isVarsity
    ? createGarmentMaterial(p, "outer", draw, disposables, {
        overrideColor: "#F6F1E6",
      })
    : createGarmentMaterial(p, isCoat ? "outer" : "top", draw, disposables, {
        swatchOnly: true,
      });
  const trimMat = isVarsity
    ? createGarmentMaterial(p, "outer", draw, disposables, {
        overrideColor: "#292040",
      })
    : createGarmentMaterial(p, isCoat ? "outer" : "top", draw, disposables, {
        solidOnly: true,
      });
  const goldAccentMat = new T.MeshStandardMaterial({
    color: "#F2B035",
    roughness: 0.42,
    metalness: 0.25,
  });
  const metalMat = new T.MeshStandardMaterial({
    color: "#E8E2F0",
    roughness: 0.25,
    metalness: 0.85,
  });
  disposables.add(goldAccentMat);
  disposables.add(metalMat);

  const addMesh = (geo, mat = fabricMat) => {
    const m = new T.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    disposables.add(geo);
    return m;
  };

  // Strict radial clearance guarantees ZERO clipping with bottoms OR between top and jacket!
  const easeW = isCoat
    ? LAYER.outer
    : hasOuter
      ? LAYER.topUnderOuter
      : LAYER.top;
  const easeD = easeW;

  const hemY = isCoat
    ? isTrench
      ? 0.52
      : isBlazer
        ? 0.85
        : 0.895
    : isDress
      ? 0.48
      : isCrop
        ? 1.07
        : 0.945;

  const neckY = 1.484;
  const openGap = isCoat ? (isTrench ? 0.2 : 0.3) : 0;

  // 1. Torso garment shell with crisp straight-draped hem
  const torsoRows = [];
  const steps = 34;
  for (let i = 0; i <= steps; i++) {
    const frac = i / steps;
    const y = lerp(hemY, neckY, frac);
    torsoRows.push((a) => {
      const refY = Math.max(0.775, y);
      const body = sampleTorso(refY, a, easeW, easeD);
      let x = body.x;
      let z = body.z;

      // Natural relaxed drape from chest down over waist
      if (y < 1.24 && !isDress && !isTrench) {
        const chest = sampleTorso(1.24, a, easeW, easeD);
        const relax = isCoat ? 0.38 : 0.24;
        const wBlend = smoothstep(1.24, 1.06, y) * smoothstep(0.86, 0.97, y);
        x = lerp(x, chest.x * 0.94, relax * wBlend);
        z = lerp(z, chest.z * 0.95, relax * wBlend);
      }

      // Graceful A-line drape for dresses and trench coats below hip
      if ((isDress || isTrench) && y < 0.92) {
        const flare = Math.pow(smoothstep(0.92, hemY, y), 1.25);
        const pleat = flare * (isDress ? 0.01 : 0.005) * Math.sin(12 * a);
        const outAmt = flare * (isDress ? 0.075 : 0.055) + pleat;
        x += Math.sin(a) * outAmt;
        z += Math.cos(a) * outAmt;
      }

      if (isTank && y > 1.37) {
        const tMask = smoothstep(1.37, 1.47, y);
        x *= 1 - 0.16 * tMask;
      }

      if (isVarsity && y < hemY + 0.04) {
        const cinch = smoothstep(hemY + 0.04, hemY, y) * 0.045;
        x *= 1 - cinch;
        z = body.zc + (z - body.zc) * (1 - cinch);
      }

      return { x, y, z };
    });
  }
  addMesh(buildRingMesh(torsoRows, 64, { openGap }));

  // Clean stitched bottom hem band on tops so the hem edge looks crisp and finished
  if (!isCoat && !isDress) {
    const hemRows = [
      (a) => sampleTorso(hemY - 0.002, a, easeW + 0.002, easeD + 0.002),
      (a) => sampleTorso(hemY + 0.016, a, easeW + 0.001, easeD + 0.001),
    ];
    addMesh(buildRingMesh(hemRows, 56), trimMat);
  }

  // 2. Collars, Lapels, Plackets & Hem Ribbing
  if (isCoat) {
    for (const side of [-1, 1]) {
      const edgePts = [];
      for (let i = 0; i <= 14; i++) {
        const y = lerp(hemY + 0.01, neckY - 0.01, i / 14);
        const refY = Math.max(0.775, y);
        const pt = sampleTorso(
          refY,
          side * openGap,
          easeW + 0.002,
          easeD + 0.002,
        );
        let x = pt.x,
          z = pt.z;
        if (isTrench && y < 0.92) {
          const flare = Math.pow(smoothstep(0.92, hemY, y), 1.25) * 0.055;
          x += Math.sin(side * openGap) * flare;
          z += Math.cos(side * openGap) * flare;
        }
        edgePts.push(new T.Vector3(x, y, z));
      }
      const edgeCurve = new T.CatmullRomCurve3(edgePts);
      addMesh(
        buildCurvedTube(edgeCurve, 0, 1, 20, 12, () => [0.014, 0.008], {
          capStart: true,
          capEnd: true,
        }),
        isVarsity ? trimMat : fabricMat,
      );

      if (isTrench || isBlazer) {
        const lapelPts = [
          new T.Vector3(side * 0.058, 1.48, 0.054),
          new T.Vector3(side * 0.122, 1.38, 0.124),
          new T.Vector3(side * 0.098, 1.24, 0.158),
          new T.Vector3(side * 0.06, 1.14, 0.15),
        ];
        const lCurve = new T.CatmullRomCurve3(lapelPts);
        addMesh(
          buildCurvedTube(
            lCurve,
            0,
            1,
            16,
            10,
            (t) => [lerp(0.012, 0.028, Math.sin(t * Math.PI)), 0.008],
            { capStart: true, capEnd: true },
          ),
          fabricMat,
        );
      }

      if (isVarsity || isTrench) {
        const ys = isVarsity
          ? [0.96, 1.06, 1.16, 1.26, 1.36]
          : [0.94, 1.07, 1.2];
        for (const by of ys) {
          const bp = sampleTorso(
            by,
            side * (openGap + 0.06),
            easeW + 0.005,
            easeD + 0.005,
          );
          const stud = addMesh(
            new T.CylinderGeometry(0.008, 0.008, 0.005, 16),
            isVarsity ? metalMat : trimMat,
          );
          stud.rotation.x = Math.PI / 2;
          stud.position.set(bp.x, bp.y, bp.z);
        }
      }
    }

    const collarRows = [
      (a) => sampleTorso(1.472, a, easeW * 0.72, easeD * 0.72),
      (a) => sampleTorso(1.508, a, easeW * 0.54, easeD * 0.54),
    ];
    addMesh(
      buildRingMesh(collarRows, 48, { openGap: openGap * 0.85 }),
      isVarsity ? trimMat : fabricMat,
    );

    if (isVarsity) {
      const hemRib = [
        (a) => sampleTorso(hemY - 0.004, a, easeW * 0.88, easeD * 0.88),
        (a) => sampleTorso(hemY + 0.032, a, easeW * 0.92, easeD * 0.92),
      ];
      addMesh(buildRingMesh(hemRib, 52, { openGap }), trimMat);
      const stripeRib = [
        (a) => sampleTorso(hemY + 0.01, a, easeW * 0.94, easeD * 0.94),
        (a) => sampleTorso(hemY + 0.019, a, easeW * 0.95, easeD * 0.95),
      ];
      addMesh(buildRingMesh(stripeRib, 52, { openGap }), goldAccentMat);
    }

    if (isTrench) {
      const beltRows = [
        (a) => sampleTorso(1.015, a, easeW + 0.006, easeD + 0.006),
        (a) => sampleTorso(1.052, a, easeW + 0.006, easeD + 0.006),
      ];
      addMesh(buildRingMesh(beltRows, 56, { openGap: 0.14 }), trimMat);
    }
  } else {
    // Crew neck ribbed collar flush on neck base
    const collarRows = [
      (a) => sampleTorso(1.474, a, easeW + 0.003, easeD + 0.003),
      (a) => sampleTorso(1.498, a, 0.014, 0.014),
      (a) => sampleTorso(1.504, a, 0.006, 0.006),
    ];
    addMesh(buildRingMesh(collarRows, 48), trimMat);

    if (isPoloOrShirt) {
      const foldRows = [
        (a) => sampleTorso(1.472, a, 0.034, 0.034),
        (a) => sampleTorso(1.508, a, 0.017, 0.017),
      ];
      addMesh(buildRingMesh(foldRows, 44, { openGap: 0.36 }), trimMat);
      for (const by of [1.43, 1.38, 1.33]) {
        const bp = sampleTorso(by, 0, easeW + 0.004, easeD + 0.004);
        const btn = addMesh(
          new T.CylinderGeometry(0.0055, 0.0055, 0.004, 14),
          metalMat,
        );
        btn.rotation.x = Math.PI / 2;
        btn.position.set(bp.x, bp.y, bp.z);
      }
    }

    if (isHoodie) {
      const hood = addMesh(new T.SphereGeometry(1, 24, 18), trimMat);
      hood.position.set(0, 1.495, -0.095);
      hood.scale.set(0.118, 0.072, 0.088);
    }
  }

  // 3. Seamless Set-in Curved Sleeves Following the Bent Arm Frenet Path
  if (!isTank) {
    const sleeveEndT = isLongSleeve ? 0.94 : 0.39;
    const sleeveEase = isCoat ? 0.025 : hasOuter ? 0.012 : 0.016;

    for (const side of [-1, 1]) {
      const armCurve = createArmCurve(side);
      addMesh(
        buildCurvedTube(
          armCurve,
          0.0,
          sleeveEndT,
          isLongSleeve ? 28 : 16,
          30,
          (t, fracL) => {
            const [rx, rz] = sampleStations(ARM_RADII, t);
            const shoulderJoin = smoothstep(0.0, 0.18, fracL);
            const capScale = lerp(0.74, 1.0, shoulderJoin);
            const cuffPinch =
              isLongSleeve && fracL > 0.88
                ? 1 - 0.15 * smoothstep(0.88, 1.0, fracL)
                : 1;
            return [
              (rx + sleeveEase) * capScale * cuffPinch,
              (rz + sleeveEase) * capScale * cuffPinch,
            ];
          },
          { capStart: false, capEnd: false },
        ),
        sleeveMat,
      );

      // Clean ribbed cuff or stitched sleeve hem band with distinct clearance
      addMesh(
        buildCurvedTube(
          armCurve,
          Math.max(0.06, sleeveEndT - 0.048),
          sleeveEndT + 0.008,
          6,
          28,
          (t) => {
            const [rx, rz] = sampleStations(ARM_RADII, t);
            const pinch = isLongSleeve ? 0.89 : 1.03;
            return [
              (rx + sleeveEase + 0.004) * pinch,
              (rz + sleeveEase + 0.004) * pinch,
            ];
          },
        ),
        isVarsity ? trimMat : sleeveMat,
      );
    }
  }
}

function addShoes(group, p, draw, disposables) {
  if (!p) return;
  const txt = [p.subCategory, p.name].join(" ").toLowerCase();
  const isBoot = /boot/.test(txt);
  const isLoafer = /loafer|flat|oxford/.test(txt);
  const isHeel = /heel|pump/.test(txt);
  const isSneaker = !isBoot && !isLoafer && !isHeel;

  const upperMat = createGarmentMaterial(p, "shoes", draw, disposables, {
    solidOnly: true,
  });
  const soleColor = isBoot || isLoafer || isHeel ? "#2B223D" : "#FAF7F2";
  const soleMat = new T.MeshStandardMaterial({
    color: soleColor,
    roughness: 0.72,
  });
  const accentMat = new T.MeshStandardMaterial({
    color: "#FFFFFF",
    roughness: 0.55,
  });
  disposables.add(soleMat);
  disposables.add(accentMat);

  // Contoured shoe sole 2D shape: rotateX(-PI/2) maps shape -Y -> +Z (forward toe!)
  const soleShape = new T.Shape();
  soleShape.moveTo(-0.044, 0.058);
  soleShape.quadraticCurveTo(-0.052, -0.02, -0.05, -0.115);
  soleShape.quadraticCurveTo(-0.046, -0.188, 0.0, -0.194);
  soleShape.quadraticCurveTo(0.048, -0.188, 0.051, -0.115);
  soleShape.quadraticCurveTo(0.052, -0.02, 0.044, 0.058);
  soleShape.quadraticCurveTo(0.0, 0.072, -0.044, 0.058);

  const soleHeight = isSneaker ? 0.024 : isBoot ? 0.028 : 0.016;
  const soleGeo = new T.ExtrudeGeometry(soleShape, {
    depth: soleHeight,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 3,
  });
  soleGeo.rotateX(-Math.PI / 2);
  disposables.add(soleGeo);

  for (const side of [-1, 1]) {
    const shoeGroup = new T.Group();
    shoeGroup.position.set(side * 0.104, 0.004, -0.012);

    const sole = new T.Mesh(soleGeo, soleMat);
    sole.castShadow = true;
    sole.receiveShadow = true;
    shoeGroup.add(sole);

    const topY = isBoot ? 0.235 : isLoafer || isHeel ? 0.072 : 0.104;
    const upperStations = [
      [soleHeight, 0.048, 0.128, 0.06],
      [soleHeight + 0.028, 0.045, 0.116, 0.055],
      [soleHeight + 0.054, 0.042, 0.078, 0.022],
      [topY, isBoot ? 0.05 : 0.044, isBoot ? 0.058 : 0.056, 0.002],
    ];
    const uRows = [];
    for (let i = 0; i <= 14; i++) {
      const y = lerp(soleHeight, topY, i / 14);
      const [rx, rz, cz] = sampleStations(upperStations, y);
      uRows.push((a) => ({
        x: Math.sin(a) * rx,
        y,
        z: cz + Math.cos(a) * rz,
      }));
    }
    const upperGeo = buildRingMesh(uRows, 32);
    const upper = new T.Mesh(upperGeo, upperMat);
    upper.castShadow = true;
    upper.receiveShadow = true;
    shoeGroup.add(upper);
    disposables.add(upperGeo);

    const toeGeo = new T.SphereGeometry(1, 20, 14);
    const toe = new T.Mesh(toeGeo, upperMat);
    toe.position.set(0, soleHeight + 0.02, 0.118);
    toe.scale.set(0.046, 0.026, 0.07);
    toe.castShadow = true;
    shoeGroup.add(toe);
    disposables.add(toeGeo);

    if (isSneaker) {
      const tongueGeo = new RoundedBoxGeometry(0.044, 0.055, 0.012, 3, 0.005);
      const tongue = new T.Mesh(tongueGeo, accentMat);
      tongue.position.set(0, 0.095, 0.052);
      tongue.rotation.x = -0.45;
      shoeGroup.add(tongue);
      disposables.add(tongueGeo);

      for (let k = 0; k < 4; k++) {
        const laceGeo = new T.CapsuleGeometry(0.0032, 0.042, 4, 8);
        const lace = new T.Mesh(laceGeo, accentMat);
        lace.rotation.z = Math.PI / 2;
        lace.position.set(0, 0.088 - k * 0.009, 0.062 + k * 0.016);
        shoeGroup.add(lace);
        disposables.add(laceGeo);
      }

      const heelTabGeo = new RoundedBoxGeometry(0.038, 0.03, 0.01, 2, 0.004);
      const heelTab = new T.Mesh(heelTabGeo, accentMat);
      heelTab.position.set(0, 0.088, -0.052);
      shoeGroup.add(heelTab);
      disposables.add(heelTabGeo);
    }

    if (isLoafer) {
      const strapGeo = new RoundedBoxGeometry(0.084, 0.012, 0.026, 2, 0.004);
      const strap = new T.Mesh(strapGeo, soleMat);
      strap.position.set(0, 0.068, 0.075);
      shoeGroup.add(strap);
      disposables.add(strapGeo);
    }

    group.add(shoeGroup);
  }
}

function addAccessory(group, p, { hasOuter }, draw, disposables) {
  if (!p) return;
  const txt = [p.subCategory, p.name].join(" ").toLowerCase();
  const bagMat = createGarmentMaterial(p, "accessory", draw, disposables, {
    solidOnly: false,
  });
  const trimMat = createGarmentMaterial(p, "accessory", draw, disposables, {
    solidOnly: true,
  });
  const brassMat = new T.MeshStandardMaterial({
    color: "#D9A84E",
    roughness: 0.25,
    metalness: 0.88,
  });
  const darkMat = new T.MeshStandardMaterial({
    color: "#221836",
    roughness: 0.35,
  });
  disposables.add(brassMat);
  disposables.add(darkMat);

  const addMesh = (geo, mat = trimMat) => {
    const m = new T.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    disposables.add(geo);
    return m;
  };

  const layerClear = hasOuter ? LAYER.outer + 0.008 : LAYER.top + 0.007;

  if (/hat|cap|beanie/.test(txt)) {
    const crown = addMesh(
      new T.SphereGeometry(0.094, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.58),
    );
    crown.position.set(0, 1.735, -0.003);
    crown.scale.set(1.0, 0.94, 1.15);
    if (!/beanie/.test(txt)) {
      const brim = addMesh(
        new T.CylinderGeometry(0.095, 0.1, 0.008, 32, 1, false, -0.95, 1.9),
      );
      brim.position.set(0, 1.738, 0.062);
      brim.rotation.x = 0.12;
      brim.scale.set(0.95, 1, 1.35);
    }
  } else if (/glass|shade/.test(txt)) {
    for (const side of [-1, 1]) {
      const lens = addMesh(
        new RoundedBoxGeometry(0.048, 0.032, 0.008, 3, 0.01),
        darkMat,
      );
      lens.position.set(side * 0.034, 1.695, 0.105);
      lens.rotation.y = side * 0.14;
    }
    const bridge = addMesh(
      new RoundedBoxGeometry(0.024, 0.005, 0.006, 2, 0.002),
      brassMat,
    );
    bridge.position.set(0, 1.699, 0.11);
  } else if (/belt/.test(txt)) {
    const rows = [
      (a) => sampleTorso(0.985, a, layerClear, layerClear),
      (a) => sampleTorso(1.022, a, layerClear, layerClear),
    ];
    addMesh(buildRingMesh(rows, 56));
    const bp = sampleTorso(1.004, 0, layerClear + 0.005, layerClear + 0.005);
    const buckle = addMesh(
      new RoundedBoxGeometry(0.056, 0.042, 0.012, 3, 0.004),
      brassMat,
    );
    buckle.position.set(bp.x, bp.y, bp.z);
  } else if (/watch/.test(txt)) {
    const wrist = createArmCurve(-1).getPoint(0.96);
    const band = addMesh(new T.TorusGeometry(0.035, 0.006, 12, 28));
    band.position.copy(wrist);
    band.rotation.x = Math.PI / 2;
    const dial = addMesh(
      new T.CylinderGeometry(0.017, 0.017, 0.008, 20),
      brassMat,
    );
    dial.position.set(wrist.x - 0.034, wrist.y, wrist.z);
    dial.rotation.z = Math.PI / 2;
  } else if (/scarf|necklace/.test(txt)) {
    const isScarf = /scarf/.test(txt);
    const pts = [];
    for (let i = 0; i <= 18; i++) {
      const a = lerp(-Math.PI, Math.PI, i / 18);
      const dip = (isScarf ? 0.055 : 0.075) * Math.max(0, Math.cos(a));
      const pt = sampleTorso(
        1.485 - dip,
        a,
        layerClear + (isScarf ? 0.01 : 0.0),
        layerClear + (isScarf ? 0.01 : 0.0),
      );
      pts.push(new T.Vector3(pt.x, pt.y, pt.z));
    }
    const curve = new T.CatmullRomCurve3(pts, true);
    addMesh(
      new T.TubeGeometry(curve, 48, isScarf ? 0.026 : 0.0045, 14, true),
      isScarf ? trimMat : brassMat,
    );
  } else if (/backpack/.test(txt)) {
    const pack = addMesh(
      new RoundedBoxGeometry(0.27, 0.34, 0.12, 5, 0.04),
      bagMat,
    );
    pack.position.set(0, 1.21, -0.185 - layerClear * 0.5);
    for (const side of [-1, 1]) {
      const sPts = [
        new T.Vector3(side * 0.095, 1.34, -0.14 - layerClear),
        sampleTorso(1.445, side * 1.45, layerClear + 0.008, layerClear + 0.008),
        sampleTorso(1.29, side * 0.85, layerClear + 0.008, layerClear + 0.008),
        sampleTorso(1.12, side * 1.35, layerClear + 0.008, layerClear + 0.008),
        new T.Vector3(side * 0.11, 1.07, -0.14 - layerClear),
      ].map((pt) => new T.Vector3(pt.x, pt.y, pt.z));
      addMesh(
        new T.TubeGeometry(new T.CatmullRomCurve3(sPts), 28, 0.014, 10, false),
      );
    }
  } else if (/tote/.test(txt)) {
    const handPos = createArmCurve(1).getPoint(1);
    const toteGroup = new T.Group();
    toteGroup.position.set(handPos.x + 0.032, handPos.y - 0.185, handPos.z + 0.008);
    toteGroup.rotation.y = -0.15;

    const bodyGeo = new RoundedBoxGeometry(0.085, 0.195, 0.22, 4, 0.016);
    const body = new T.Mesh(bodyGeo, bagMat);
    body.castShadow = true;
    body.receiveShadow = true;
    toteGroup.add(body);
    disposables.add(bodyGeo);

    const rimGeo = new RoundedBoxGeometry(0.09, 0.026, 0.226, 3, 0.008);
    const rim = new T.Mesh(rimGeo, trimMat);
    rim.position.y = 0.084;
    toteGroup.add(rim);
    disposables.add(rimGeo);

    const badgeGeo = new RoundedBoxGeometry(0.01, 0.028, 0.028, 2, 0.004);
    const badge = new T.Mesh(badgeGeo, brassMat);
    badge.position.set(0.044, 0.032, 0);
    toteGroup.add(badge);
    disposables.add(badgeGeo);

    for (const sx of [-0.03, 0.03]) {
      const hCurve = new T.CatmullRomCurve3([
        new T.Vector3(sx, 0.085, -0.058),
        new T.Vector3(sx * 0.7, 0.195, -0.042),
        new T.Vector3(sx * 0.4, 0.228, 0),
        new T.Vector3(sx * 0.7, 0.195, 0.042),
        new T.Vector3(sx, 0.085, 0.058),
      ]);
      const hGeo = new T.TubeGeometry(hCurve, 24, 0.0075, 10, false);
      const hMesh = new T.Mesh(hGeo, trimMat);
      hMesh.castShadow = true;
      toteGroup.add(hMesh);
      disposables.add(hGeo);
    }
    group.add(toteGroup);
  } else {
    const strapOffset = layerClear + 0.006;
    const bagHipY = 0.875;
    const bagHipAng = 1.25;
    const bagAnchor = sampleTorso(
      bagHipY,
      bagHipAng,
      strapOffset + 0.022,
      strapOffset + 0.022,
    );

    const frontStrap = [];
    const backStrap = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const y = lerp(1.448, bagHipY + 0.05, t);
      const aFront = lerp(-1.38, bagHipAng - 0.12, t);
      const pf = sampleTorso(y, aFront, strapOffset, strapOffset);
      frontStrap.push(new T.Vector3(pf.x, pf.y, pf.z));

      const aBack = lerp(-1.78, -Math.PI * 2 + bagHipAng + 0.12, t);
      const pb = sampleTorso(y, aBack, strapOffset, strapOffset);
      backStrap.push(new T.Vector3(pb.x, pb.y, pb.z));
    }

    const fullLoop = [...frontStrap, ...backStrap.reverse()];
    const strapCurve = new T.CatmullRomCurve3(fullLoop, true);
    addMesh(new T.TubeGeometry(strapCurve, 72, 0.0085, 10, true), trimMat);

    const bagGroup = new T.Group();
    bagGroup.position.set(bagAnchor.x, bagHipY, bagAnchor.z);
    bagGroup.rotation.y = bagHipAng - Math.PI / 2;
    bagGroup.rotation.z = -0.06;

    const bodyGeo = new RoundedBoxGeometry(0.185, 0.145, 0.068, 5, 0.02);
    const body = new T.Mesh(bodyGeo, bagMat);
    body.castShadow = true;
    body.receiveShadow = true;
    bagGroup.add(body);
    disposables.add(bodyGeo);

    const flapGeo = new RoundedBoxGeometry(0.188, 0.074, 0.016, 4, 0.008);
    const flap = new T.Mesh(flapGeo, trimMat);
    flap.position.set(0, 0.032, 0.034);
    flap.castShadow = true;
    bagGroup.add(flap);
    disposables.add(flapGeo);

    const claspGeo = new RoundedBoxGeometry(0.026, 0.022, 0.01, 3, 0.003);
    const clasp = new T.Mesh(claspGeo, brassMat);
    clasp.position.set(0, 0.0, 0.044);
    bagGroup.add(clasp);
    disposables.add(claspGeo);

    group.add(bagGroup);
  }
}

// ---------------------------------------------------------------------------
// Matte Dark Clay Studio Turntable Pedestal + Single Volt Inlay Ring
// ---------------------------------------------------------------------------
function addPedestal(group, disposables) {
  const topMat = new T.MeshStandardMaterial({
    color: "#26262E",
    roughness: 0.62,
    metalness: 0.06,
  });
  const rimMat = new T.MeshStandardMaterial({
    color: "#141418",
    roughness: 0.72,
    metalness: 0.1,
  });
  const accentRingMat = new T.MeshBasicMaterial({
    color: "#D2FF37",
    side: T.DoubleSide,
  });
  const orchidRingMat = new T.MeshBasicMaterial({
    color: "#DF5BFF",
    side: T.DoubleSide,
  });
  const shadowMat = new T.ShadowMaterial({
    opacity: 0.4,
  });

  disposables.add(topMat);
  disposables.add(rimMat);
  disposables.add(accentRingMat);
  disposables.add(orchidRingMat);
  disposables.add(shadowMat);

  const deckGeo = new T.CylinderGeometry(0.415, 0.428, 0.04, 72);
  const deck = new T.Mesh(deckGeo, topMat);
  deck.position.y = -0.02;
  deck.receiveShadow = true;
  group.add(deck);
  disposables.add(deckGeo);

  const rimGeo = new T.CylinderGeometry(0.438, 0.442, 0.018, 72);
  const rim = new T.Mesh(rimGeo, rimMat);
  rim.position.y = -0.048;
  group.add(rim);
  disposables.add(rimGeo);

  const ringGeo = new T.RingGeometry(0.328, 0.34, 72);
  const ring = new T.Mesh(ringGeo, accentRingMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.0015;
  group.add(ring);
  disposables.add(ringGeo);

  const outerRingGeo = new T.RingGeometry(0.428, 0.438, 72);
  const outerRing = new T.Mesh(outerRingGeo, orchidRingMat);
  outerRing.rotation.x = -Math.PI / 2;
  outerRing.position.y = -0.038;
  group.add(outerRing);
  disposables.add(outerRingGeo);

  const shadowPlane = new T.CircleGeometry(0.41, 64);
  const shadowMesh = new T.Mesh(shadowPlane, shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.002;
  shadowMesh.receiveShadow = true;
  group.add(shadowMesh);
  disposables.add(shadowPlane);
}

// ---------------------------------------------------------------------------
// Public Entry: Build Complete Dressed Mannequin Scene
// ---------------------------------------------------------------------------
export function buildMannequinScene(scene, pieces, draw) {
  const disposables = new Set();
  const root = new T.Group();
  scene.add(root);

  const get = (c) => pieces.find((p) => p?.category === c);
  const top = get("Top");
  const bottom = get("Bottom");
  const outer = get("Outerwear");
  const shoe = get("Shoes");
  const bag = get("Accessory");

  const isDress = /dress/i.test([top?.subCategory, top?.name].join(" "));
  const isBoot = /boot/i.test([shoe?.subCategory, shoe?.name].join(" "));

  addMannequinBody(root, disposables);
  addBottom(root, bottom, { isBoot, isDress }, draw, disposables);
  addTopOrOuter(
    root,
    top,
    { isCoat: false, hasOuter: !!outer, isDress },
    draw,
    disposables,
  );
  addTopOrOuter(
    root,
    outer,
    { isCoat: true, hasOuter: false, isDress: false },
    draw,
    disposables,
  );
  addShoes(root, shoe, draw, disposables);
  addAccessory(root, bag, { hasOuter: !!outer }, draw, disposables);
  addPedestal(root, disposables);

  return () => {
    scene.remove(root);
    disposables.forEach((res) => {
      if (res?.dispose) res.dispose();
    });
  };
}
