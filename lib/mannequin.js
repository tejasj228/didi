import { addShirt } from "./cutShirt";
import { addShoes } from "./footwear";
import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { palette } from "./engine";
import { createGarmentMaterial, trimColor } from "./textile";
import { mountForm } from "./form";
import {
  sleeveOf,
  garmentText,
  carryOf,
  isDress as onePiece,
  hemHeight,
  isSkirt,
} from "./garment";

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
    new T.Vector3(side * 0.211, 1.36, -0.009), // deltoid outer
    new T.Vector3(side * 0.234, 1.225, -0.014), // mid bicep
    new T.Vector3(side * 0.267, 1.085, -0.022), // elbow
    new T.Vector3(side * 0.281, 0.945, 0.014), // mid forearm
    new T.Vector3(side * 0.292, 0.812, 0.041), // wrist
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
        idx.push(k - stride - 1, k - stride, k, k - stride - 1, k, k - 1);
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
  const brassRing = add(
    new T.TorusGeometry(0.0545, 0.0032, 14, 48),
    brass,
    false,
  );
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
    foot.position.set(side * 0.104, 0.032, 0.048);
    foot.scale.set(0.038, 0.029, 0.092);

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
    handGroup.quaternion.setFromUnitVectors(new T.Vector3(0, -1, 0), wristTan);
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
  const txt = garmentText(p),
    hem = hemHeight(p, isBoot),
    skirt = isSkirt(p);
  const legging = /legging|tight/.test(txt),
    wide = /cargo|wide|palazzo|relaxed|bermuda|short/.test(txt),
    denim = /jean|denim/.test(txt);
  const jogger = /jogger/.test(txt);
  const material = (role, opts) =>
    createGarmentMaterial(p, role, draw, disposables, opts);
  const trim = material("bottom", { solidOnly: true }),
    dye = trim.color.clone();
  const stitch = new T.MeshStandardMaterial({
    color: denim ? "#B9905D" : dye.clone().multiplyScalar(0.63),
    roughness: 0.85,
  });
  const brass = new T.MeshStandardMaterial({
    color: denim ? "#B28952" : "#A3A2A2",
    roughness: 0.36,
    metalness: 0.48,
  });
  disposables.add(stitch);
  disposables.add(brass);
  const add = (geo, mat = trim) => {
    const mesh = new T.Mesh(geo, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    disposables.add(geo);
    return mesh;
  };
  const line = (points, r = 0.0012, mat = stitch) =>
    add(
      new T.TubeGeometry(
        new T.CatmullRomCurve3(points.map((v) => new T.Vector3(v.x, v.y, v.z))),
        Math.max(12, points.length * 2),
        r,
        6,
        false,
      ),
      mat,
    );
  const rivet = (pt, r = 0.004) => {
    const stud = add(new T.SphereGeometry(r, 12, 9), brass);
    stud.position.copy(pt);
  };
  const rows = (n, fn) => Array.from({ length: n + 1 }, (_, i) => fn(i / n));
  const hipEase = legging ? 0.008 : 0.014;
  const waist = (y, a, l = 0) => sampleTorso(y, a, hipEase + l, hipEase + l);
  if (skirt) {
    const skirtPt = (y, a, extra = 0) => {
      const flare = Math.pow(smoothstep(0.947, hem, y), 1.25);
      const ripple =
        0.009 * Math.sin(16 * a + y) + 0.002 * Math.sin(22 * a + y * 3);
      const drape = flare * (0.092 + ripple) + extra;
      const pt = waist(Math.max(0.89, y), a);
      return {
        x: pt.x + Math.sin(a) * drape,
        y: y + flare * 0.003 * Math.cos(a * 7),
        z: pt.z + Math.cos(a) * drape,
      };
    };
    add(
      buildRingMesh(
        rows(54, (t) => (a) => skirtPt(lerp(hem, 1.017, t), a)),
        112,
      ),
      material("bottom"),
    );
    add(
      buildRingMesh(
        rows(3, (t) => (a) => skirtPt(hem + 0.013 * t, a, 0.001)),
        112,
      ),
    );
  } else {
    // Bifurcated pattern: the front/back inseams converge gradually into the
    // centre rise. Both legs share the same boundary at the waist and gusset.
    const crotch = legging ? 0.785 : 0.747;
    const join = 0.855;
    const ease = legging ? 0.006 : wide ? 0.017 : 0.012;
    const shape = (side, y, a, delta = 0) => {
      const [rx, rz, cx, cz] = sampleStations(LEG_STATIONS, Math.min(y, 0.827));
      const s = Math.sin(a),
        c = Math.cos(a),
        outside = s * side;
      const above = smoothstep(crotch, join, y);
      const floor = legging ? 0.026 : wide ? 0.083 : jogger ? 0.057 : 0.072;
      const loose = legging ? 0 : 1;
      const bend = Math.exp(-Math.pow((y - 0.48) / 0.101, 2));
      const bottomFold = Math.exp(-Math.pow((y - hem - 0.041) / 0.055, 2));
      const wave =
        0.0028 * Math.sin(8 * a + y * 5) +
        0.0018 * Math.cos(11 * a - 4 * y) +
        0.0043 * bend * Math.sin(65 * y + a * 3 + side * 2) +
        0.0029 * bottomFold * Math.cos(y * 97 - a * 2);
      const pinch = jogger ? 0.02 * smoothstep(hem + 0.081, hem, y) : 0;
      const cloth = (loose * wave - pinch) * (1 - above);
      const radiusX = Math.max(rx + ease, floor) + cloth,
        radiusZ = Math.max(rz + ease, floor * 1.08) + cloth;
      const inner = smoothstep(crotch - 0.116, crotch, y);
      const mid = cx;
      const reach = lerp(Math.min(radiusX, mid - 0.004), mid, inner);
      let x = side * mid + s * (outside < 0 ? reach : radiusX);
      let z = cz + c * radiusZ;
      if (y >= crotch) {
        const angle = side * Math.acos(clamp(c, -1, 1));
        const hip = waist(Math.max(0.775, y), angle);
        if (outside < 0) {
          // Reduce the interior quadrant to a shared seam, from crotch up to fly.
          const q = smoothstep(crotch, crotch + 0.051, y);
          const arc = side * (c >= 0 ? 0 : Math.PI);
          const seam = waist(Math.max(0.775, y), arc);
          const slope = Math.sin(
            (Math.min(1, Math.abs(c) * 1.4) * Math.PI) / 2,
          );
          x = lerp(x, 0, q);
          z = lerp(z, seam.zc + (seam.z - seam.zc) * lerp(slope, 1, q), q);
        } else {
          const q = smoothstep(crotch, crotch + 0.051, y);
          const spread = 1 - Math.abs(s);
          x = lerp(x, hip.x, Math.max(above, q * spread));
          z = lerp(z, hip.z, Math.max(above, q * spread));
        }
      }
      return { x: x + s * delta, y, z: z + c * delta };
    };
    const riseMat = material("rise");
    const gusset = add(new T.SphereGeometry(1, 48, 32));
    gusset.position.set(0, crotch + 0.044, -0.004);
    gusset.scale.set(0.072, 0.054, 0.093);
    for (const side of [-1, 1]) {
      const pt = (y, a, d = 0) => shape(side, y, a, d);
      const leg = add(
        buildRingMesh(
          rows(50, (t) => (a) => pt(lerp(hem, crotch, t), a)),
          80,
        ),
        material("bottom", { leg: side }),
      );
      leg.name = "trouser-leg";
      add(
        buildRingMesh(
          rows(32, (t) => (a) => pt(lerp(crotch, 1.018, t), a)),
          80,
        ),
        riseMat,
      );
      const cuff = jogger ? 0.046 : denim ? 0.024 : 0.014;
      add(
        buildRingMesh(
          rows(5, (t) => (a) => pt(hem + t * cuff, a, 0.002)),
          80,
        ),
      );
      for (const h of [0.004, cuff - 0.003])
        line(
          rows(64, (t) => pt(hem + h, 2 * Math.PI * t, 0.0026)),
          0.0008,
        );
      if (!legging) {
        line(
          rows(50, (t) => pt(lerp(hem + cuff, 1.002, t), side * 1.57, 0.0015)),
        );
        if (denim)
          line(
            rows(46, (t) => pt(lerp(hem + cuff, 1, t), side * 1.52, 0.0015)),
            0.00072,
          );
        // Pocket openings follow the garment surface, with pressed seams and rivets.
        const pocket = rows(18, (t) =>
          waist(
            0.986 - 0.084 * Math.sin((t * Math.PI) / 2),
            side * (0.52 + 0.84 * t),
            0.0023,
          ),
        );
        line(pocket, 0.0028, trim);
        line(pocket, 0.001);
        if (denim) {
          rivet(pocket[0]);
          rivet(pocket.at(-1));
        }
        const rear = rows(24, (t) =>
          waist(
            0.955 - 0.073 * Math.sin(t * Math.PI) ** 0.4,
            side * (2.19 + 0.71 * t),
            0.0025,
          ),
        );
        line(rear);
        line(
          rows(16, (t) =>
            waist(
              0.95 - 0.01 * Math.sin(t * Math.PI),
              side * (2.19 + 0.71 * t),
              0.002,
            ),
          ),
        );
      }
      if (/cargo/.test(txt)) {
        const mid = Math.max(hem + 0.082, 0.635);
        const point = pt(mid, side * 1.57);
        const pocket = add(
          new RoundedBoxGeometry(0.024, 0.122, 0.115, 4, 0.009),
        );
        pocket.position.set(point.x, mid, point.z);
        const flap = add(new RoundedBoxGeometry(0.023, 0.037, 0.118, 4, 0.005));
        flap.position.set(point.x + side * 0.007, mid + 0.045, point.z);
        rivet(new T.Vector3(point.x + side * 0.019, mid + 0.042, point.z));
      }
    }
    if (!legging)
      line(
        rows(24, (t) =>
          waist(0.988 - 0.118 * t, 0.11 * Math.cos(t * 1.58), 0.0025),
        ),
      );
  }
  add(
    buildRingMesh(
      rows(5, (t) => (a) => waist(0.982 + t * 0.038, a, 0.002)),
      72,
    ),
  );
  if (!legging) {
    for (const a of [-2.51, -1.33, -0.37, 0.37, 1.33, 2.51])
      line(
        rows(5, (t) => waist(0.975 + 0.047 * t, a, 0.005)),
        0.005,
        trim,
      );
    rivet(waist(1.002, 0, 0.002), 0.006);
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
  const txt = garmentText(p);
  if (!isCoat && !isDress && !/kurta|sweater|sweatshirt|hoodie/.test(txt)) {
    addShirt(group, p, hasOuter, draw, disposables);
    return;
  }
  const isVarsity = isCoat && /varsity|bomber/.test(txt);
  const isTrench = isCoat && /trench|coat|overcoat/.test(txt);
  const isBlazer = isCoat && /blazer/.test(txt);
  const isHoodie = /hoodie/.test(txt);

  const isTank = sleeveOf(p) === "Sleeveless";
  const isCrop = !isCoat && /crop/.test(txt);
  const isLongSleeve = sleeveOf(p) === "Long";
  const openGap = isCoat ? (isTrench ? 0.2 : 0.3) : 0;
  const fabricMat = createGarmentMaterial(
    p,
    isCoat ? "outer" : "top",
    draw,
    disposables,
    { gap: openGap },
  );
  const varsitySleeveHex = trimColor(p, "#F6F1E6");
  const sleeveMat = isVarsity
    ? createGarmentMaterial(p, "outer", draw, disposables, {
        overrideColor: varsitySleeveHex,
      })
    : createGarmentMaterial(p, isCoat ? "outer" : "top", draw, disposables, {
        swatchOnly: true,
      });
  const trimMat = isVarsity
    ? createGarmentMaterial(p, "outer", draw, disposables, {
        overrideColor: palette[p.colorName]?.hex || "#292733",
      })
    : createGarmentMaterial(p, isCoat ? "outer" : "top", draw, disposables, {
        solidOnly: true,
      });
  const goldAccentMat = new T.MeshStandardMaterial({
    color: isVarsity ? varsitySleeveHex : "#F2B035",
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

  // Provide extra ease for outer layers.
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
      ? hemHeight(p)
      : /kurta/.test(txt)
        ? 0.606
        : isCrop
          ? 1.07
          : 0.945;

  const neckY = 1.484;

  // 1. Torso garment shell with crisp straight-draped hem
  const torsoRows = [];
  const steps = 62;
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
      if ((isDress || isTrench || /kurta/.test(txt)) && y < 0.92) {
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
        const cinch = smoothstep(hemY + 0.04, hemY, y) * 0.073;
        x *= 1 - cinch;
        z = body.zc + (z - body.zc) * (1 - cinch);
      }

      const lower = smoothstep(1.34, 1.04, y) * smoothstep(0.85, 1.02, y);
      const folds =
        lower *
        (0.0028 * Math.sin(10 * a + y * 5) +
          0.0019 * Math.sin(15 * a - y * 10) +
          0.0012 * Math.cos(27 * a + 26 * y));
      const underarm =
        0.0032 *
        Math.sin(76 * y + 8 * a) *
        Math.exp(-Math.pow((y - 1.268) / 0.085, 2)) *
        Math.pow(Math.sin(a), 4);
      const lift =
        folds + underarm + (isCoat ? 0.007 * smoothstep(1.1, 0.94, y) : 0);
      return { x: x + Math.sin(a) * lift, y, z: z + Math.cos(a) * lift };
    });
  }
  addMesh(buildRingMesh(torsoRows, 108, { openGap }));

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
      if (isVarsity || isBlazer) {
        const welt = Array.from({ length: 14 }, (_, i) => {
          const t = i / 13;
          const pt = sampleTorso(
            0.968 + t * 0.128,
            side * (1.07 - t * 0.36),
            easeW + 0.012,
            easeD + 0.012,
          );
          return new T.Vector3(pt.x, pt.y, pt.z);
        });
        addMesh(
          buildCurvedTube(
            new T.CatmullRomCurve3(welt),
            0,
            1,
            20,
            9,
            () => [0.008, 0.003],
            { capStart: true, capEnd: true },
          ),
          isVarsity ? sleeveMat : trimMat,
        );
      }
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
            side * (openGap + 0.098),
            easeW + 0.009 + 0.012 * smoothstep(1.25, 0.96, by),
            easeD + 0.009 + 0.012 * smoothstep(1.25, 0.96, by),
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
        (a) => sampleTorso(hemY - 0.004, a, easeW + 0.004, easeD + 0.004),
        (a) => sampleTorso(hemY + 0.032, a, easeW + 0.011, easeD + 0.011),
      ];
      addMesh(buildRingMesh(hemRib, 52, { openGap }), trimMat);
      const stripeRib = [
        (a) => sampleTorso(hemY + 0.01, a, easeW + 0.011, easeD + 0.011),
        (a) => sampleTorso(hemY + 0.019, a, easeW + 0.013, easeD + 0.013),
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

    if (isHoodie) {
      const hood = addMesh(new T.SphereGeometry(1, 24, 18), trimMat);
      hood.position.set(0, 1.495, -0.095);
      hood.scale.set(0.118, 0.072, 0.088);
    }
  }

  // 3. Seamless Set-in Curved Sleeves Following the Bent Arm Frenet Path
  if (!isTank) {
    const sleeveEndT = {
      Short: 0.37,
      Elbow: 0.535,
      "Three-quarter": 0.748,
      Long: 0.957,
    }[sleeveOf(p)];
    const sleeveEase = isCoat ? 0.024 : hasOuter ? 0.011 : 0.015;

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
            const capScale =
              lerp(0.91, 1, shoulderJoin) +
              (isLongSleeve
                ? 0.04 *
                  Math.sin(t * 55) *
                  Math.exp(-Math.pow((t - 0.65) / 0.17, 2))
                : 0);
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
        trimMat,
      );
    }
  }
}

function addAccessory(group, p, { hasOuter }, draw, disposables) {
  if (!p) return;
  const txt = garmentText(p);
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

  if (/earring/.test(txt)) {
    for (const side of [-1, 1]) {
      const hoop = addMesh(
        new T.TorusGeometry(0.014, 0.0025, 10, 32),
        brassMat,
      );
      hoop.position.set(side * 0.073, 1.625, 0.001);
      hoop.rotation.y = 0.54 * side;
    }
  } else if (/\btie\b/.test(txt)) {
    const knot = addMesh(new RoundedBoxGeometry(0.039, 0.034, 0.025, 6, 0.009));
    knot.position.set(0, 1.437, 0.126);
    const rows = Array.from({ length: 40 }, (_, i) => {
      const t = i / 39,
        y = 1.432 - 0.377 * t;
      const pt = sampleTorso(y, 0, layerClear + 0.012, layerClear + 0.012);
      return (a) => ({
        x: Math.sin(a) * (0.012 + 0.023 * t) * (1 - smoothstep(0.91, 1, t)),
        y,
        z: pt.z + Math.cos(a) * 0.004,
      });
    });
    addMesh(buildRingMesh(rows, 20));
  } else if (/hat|cap|beanie/.test(txt)) {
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
  } else if (/watch|bracelet/.test(txt)) {
    const wrist = createArmCurve(-1).getPoint(0.96);
    const band = addMesh(new T.TorusGeometry(0.035, 0.006, 12, 28));
    band.position.copy(wrist);
    band.rotation.x = Math.PI / 2;
    if (!/watch/.test(txt)) return;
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
  } else if (carryOf(p) === "Back") {
    const pack = addMesh(
      new RoundedBoxGeometry(0.25, 0.33, 0.11, 5, 0.036),
      bagMat,
    );
    pack.position.set(0, 1.21, -0.18 - layerClear * 0.5);
    for (const side of [-1, 1]) {
      const sPts = [
        new T.Vector3(side * 0.09, 1.35, -0.14 - layerClear),
        sampleTorso(1.448, side * 1.4, layerClear + 0.005, layerClear + 0.005),
        sampleTorso(1.29, side * 1.0, layerClear + 0.005, layerClear + 0.005),
        sampleTorso(1.13, side * 1.38, layerClear + 0.005, layerClear + 0.005),
        new T.Vector3(side * 0.1, 1.07, -0.14 - layerClear),
      ].map((pt) => new T.Vector3(pt.x, pt.y, pt.z));
      addMesh(
        new T.TubeGeometry(new T.CatmullRomCurve3(sPts), 28, 0.01, 10, false),
        trimMat,
      );
    }
  } else if (carryOf(p) === "Hand") {
    const handPos = createArmCurve(1).getPoint(1);
    const toteGroup = new T.Group();
    toteGroup.position.set(
      handPos.x + 0.007,
      handPos.y - 0.344,
      handPos.z + 0.038,
    );
    toteGroup.rotation.y = -0.52;
    if (/wallet|clutch/.test(txt)) {
      toteGroup.scale.set(0.63, 0.56, 0.82);
      toteGroup.position.y = 0.657;
    }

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

    if (!/wallet|clutch/.test(txt))
      for (const sx of [-0.03, 0.03]) {
        const hCurve = new T.CatmullRomCurve3([
          new T.Vector3(sx, 0.085, -0.058),
          new T.Vector3(sx * 0.7, 0.195, -0.042),
          new T.Vector3(sx * 0.2 - 0.011, 0.224, 0),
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
    // Sleek hanging crossbody sidebag resting flush against the outer back-side hip, completely clear of the forearm
    const strapOffset = layerClear + 0.007;
    const bagHipY = 0.835;
    const bagHipAng = 1.82; // outer right hip behind the forearm
    const bagAnchor = sampleTorso(
      bagHipY,
      bagHipAng,
      strapOffset + 0.028,
      strapOffset + 0.028,
    );

    // A flat webbing ribbon with bound edges follows the shoulder and chest.
    const shoulder = carryOf(p) === "Shoulder";
    const s = shoulder ? 1 : -1;
    const off = hasOuter ? 0.025 : 0;
    const v = (x, y, z) => new T.Vector3(x, y, z);
    const curve = new T.CatmullRomCurve3([
      v(bagAnchor.x + 0.017, 0.904, bagAnchor.z + 0.064),
      v(0.203, 0.958, 0.056 + off),
      v(shoulder ? 0.171 : 0.133, 1.041, (shoulder ? 0.086 : 0.103) + off),
      v(shoulder ? 0.152 : 0.021, 1.208, (shoulder ? 0.105 : 0.155) + off),
      v(s * 0.104, 1.357, (shoulder ? 0.129 : 0.136) + off),
      v(s * 0.129, 1.433, 0.087 + off),
      v(s * 0.137, 1.466 + off * 0.4, 0.003),
      v(s * 0.131, 1.443, -0.069 - off),
      v(s * 0.105, 1.358, -0.125 - off),
      v(shoulder ? 0.152 : 0.032, 1.192, -0.14 - off),
      v(shoulder ? 0.174 : 0.142, 1.035, -0.118 - off),
      v(bagAnchor.x - 0.017, 0.905, bagAnchor.z - 0.065),
    ]);
    const points = curve.getPoints(120);
    const coords = [],
      uv = [],
      index = [],
      bindings = [[], []];
    points.forEach((point, i) => {
      const tan = curve.getTangent(i / 120);
      const side = v(1, 0, 0).addScaledVector(tan, -tan.x).normalize();
      for (const dir of [-1, 1]) {
        const pt = point.clone().addScaledVector(side, dir * 0.014);
        coords.push(...pt.toArray());
        uv.push((dir + 1) / 2, i / 120);
        bindings[(dir + 1) / 2].push(pt);
      }
      if (i) {
        const n = i * 2;
        index.push(n - 2, n - 1, n + 1, n - 2, n + 1, n);
      }
    });
    const strap = new T.BufferGeometry();
    strap.setIndex(index);
    strap.setAttribute("position", new T.Float32BufferAttribute(coords, 3));
    strap.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
    strap.computeVertexNormals();
    addMesh(strap, trimMat);
    const hem = trimMat.clone();
    hem.color.multiplyScalar(0.64);
    disposables.add(hem);
    for (const edge of bindings)
      addMesh(
        new T.TubeGeometry(new T.CatmullRomCurve3(edge), 144, 0.0016, 7, false),
        hem,
      );
    const slide = addMesh(
      new RoundedBoxGeometry(0.035, 0.022, 0.006, 4, 0.002),
      brassMat,
    );
    slide.position.copy(curve.getPoint(0.297));
    slide.rotation.z = shoulder ? 0.12 : 0.55;
    const inset = addMesh(
      new RoundedBoxGeometry(0.027, 0.014, 0.006, 3, 0.001),
    );
    inset.position.copy(slide.position);
    inset.position.z += 0.002;
    inset.rotation.z = slide.rotation.z;
    const bagGroup = new T.Group();
    bagGroup.position.set(bagAnchor.x, bagHipY, bagAnchor.z);
    // Align local +Z (front flap) directly along outward hip normal (sin(a), 0, cos(a))
    bagGroup.rotation.y = bagHipAng;
    bagGroup.rotation.x = 0.05;

    const bodyGeo = new RoundedBoxGeometry(0.175, 0.15, 0.058, 5, 0.018);
    const body = new T.Mesh(bodyGeo, bagMat);
    body.castShadow = true;
    body.receiveShadow = true;
    bagGroup.add(body);
    disposables.add(bodyGeo);

    const flapGeo = new RoundedBoxGeometry(0.179, 0.074, 0.014, 4, 0.007);
    const flap = new T.Mesh(flapGeo, trimMat);
    flap.position.set(0, 0.036, 0.029);
    flap.castShadow = true;
    bagGroup.add(flap);
    disposables.add(flapGeo);

    // Brass D-rings where strap meets top corners of the sidebag
    for (const sx of [-0.072, 0.072]) {
      const ringGeo = new T.TorusGeometry(0.009, 0.0025, 8, 18);
      const ring = new T.Mesh(ringGeo, brassMat);
      ring.position.set(sx, 0.074, 0);
      bagGroup.add(ring);
      disposables.add(ringGeo);
    }

    const claspGeo = new RoundedBoxGeometry(0.024, 0.02, 0.01, 3, 0.003);
    const clasp = new T.Mesh(claspGeo, brassMat);
    clasp.position.set(0, 0.002, 0.039);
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
// Public Entry: Split Base Mannequin (mounted ONCE) & Swappable Garments (<5ms)
// ---------------------------------------------------------------------------
export function buildMannequinBase(scene, draw) {
  const disposables = new Set();
  const root = new T.Group();
  scene.add(root);

  const form = mountForm(root, draw, () => addMannequinBody(root, disposables));
  scene.userData.form = form;
  addPedestal(root, disposables);

  return () => {
    form.dispose();
    scene.remove(root);
    disposables.forEach((res) => {
      if (res?.dispose) res.dispose();
    });
  };
}

export function buildGarments(scene, pieces, draw) {
  scene.userData.form?.apply(pieces);
  const disposables = new Set();
  const root = new T.Group();
  scene.add(root);

  const get = (c) => pieces.find((p) => p?.category === c);
  const top = get("Top");
  const bottom = get("Bottom");
  const outer = get("Outerwear");
  const shoe = get("Shoes");

  const isDress = onePiece(top);
  const isBoot = /boot/i.test(garmentText(shoe));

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
  for (const acc of pieces.filter((p) => p.category === "Accessory"))
    addAccessory(root, acc, { hasOuter: !!outer }, draw, disposables);

  return () => {
    scene.remove(root);
    disposables.forEach((res) => {
      if (res?.dispose) res.dispose();
    });
  };
}
