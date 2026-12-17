import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { colorHex, garmentText } from "./garment";
import { grain, trimColor } from "./textile";
import { palette } from "./engine";

const clamp = (x) => Math.max(0, Math.min(x, 1));
const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));
// Coordinates follow a shoe last from heel to toe, including instep and toe spring.
function interpolate(keys, z) {
  let i = 1;
  while (i < keys.length - 1 && z > keys[i][0]) i++;
  const [l, a] = keys[i - 1],
    [r, b] = keys[i],
    t = clamp((z - l) / (r - l));
  const [x, y] = keys[Math.max(i - 2, 0)],
    [u, v] = keys[Math.min(i + 1, keys.length - 1)];
  const m0 = ((b - y) * (r - l)) / (r - x),
    m1 = ((v - a) * (r - l)) / (u - l);
  return a + (b - a) * smooth(t) + m0 * t * (1 - t) ** 2 - m1 * (1 - t) * t * t;
}
const V = (x, y, z) => new T.Vector3(x, y, z);
function patch(cols, rows, point) {
  const v = [],
    uv = [],
    indices = [];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i <= cols; i++) {
      const u = i / cols,
        w = j / rows,
        p = point(u, w);
      v.push(p.x, p.y, p.z);
      uv.push(u, w);
      if (i && j) {
        const n = i + (cols + 1) * j;
        indices.push(n - cols - 2, n - 1, n, n - cols - 2, n, n - cols - 1);
      }
    }
  const g = new T.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute("position", new T.Float32BufferAttribute(v, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}
export function addShoes(group, p, draw, resources) {
  if (!p) return;
  const name = garmentText(p),
    boot = /boot/.test(name),
    high = boot || /high[ -]?top/.test(name);
  const open = /sandal|slide|flip|slipper/.test(name),
    heel = /heel|pump/.test(name);
  const loafer = /loafer|flats|ballet/.test(name),
    derby = /oxford|derby|lace-up shoes|formal/.test(name);
  const sport = !open && !boot && !heel && !loafer && !derby;
  const material = (color, roughness = 0.65, metalness = 0, bump = null) => {
    const m = new T.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      side: T.DoubleSide,
      ...(bump ? { bumpMap: grain(bump), bumpScale: 0.0016 } : {}),
    });
    resources.add(m);
    return m;
  };
  const dye = new T.Color(colorHex(p, palette));
  const rubber = material(
    sport ? "#DDDCD5" : open ? "#51463F" : "#332D29",
    0.78,
  );
  const tread = material(sport ? "#51515B" : "#211F22", 0.92);
  const base = material(
    dye,
    sport ? 0.74 : 0.44,
    0,
    sport ? "mesh" : "leather",
  );
  const trim = material(dye.clone().multiplyScalar(0.76), 0.48, 0, "leather");
  const sidewall = material(
    trimColor(p, dye.clone().lerp(new T.Color("#b9b6ae"), 0.12)),
    0.49,
  );
  const lace = material(
    sport
      ? dye.getHSL({}).l < 0.08
        ? "#474446"
        : "#F8F4EA"
      : dye.clone().multiplyScalar(0.54),
    0.76,
  );
  const piping = material(
    sport ? "#ECEBE4" : dye.clone().lerp(new T.Color("#cec2ae"), 0.16),
  );
  const metal = material("#AA9E8B", 0.26, 0.58);
  // Batch all the small construction details into one draw per material.
  const batches = new Map();
  function add(g, m) {
    const geo = g.index ? g.toNonIndexed() : g;
    if (geo !== g) g.dispose();
    if (!batches.has(m)) batches.set(m, []);
    batches.get(m).push(geo);
  }
  const box = (x, y, z, w, h, d, m) =>
    add(new RoundedBoxGeometry(w, h, d, 2, 0.0015).translate(x, y, z), m);
  const pipe = (fn, m, r = 0.001, count = 20) =>
    add(
      new T.TubeGeometry(
        new T.CatmullRomCurve3(
          Array.from({ length: count + 1 }, (_, i) => fn(i / count)),
        ),
        count,
        r,
        7,
        false,
      ),
      m,
    );
  const soleY = heel
    ? 0.012
    : boot
      ? 0.029
      : sport
        ? 0.026
        : open
          ? 0.017
          : 0.019;
  const widthKeys = [
    [-0.076, 0],
    [-0.069, 0.028],
    [-0.045, 0.046],
    [-0.012, 0.049],
    [0.043, 0.046],
    [0.088, 0.054],
    [0.127, 0.057],
    [0.158, 0.049],
    [0.18, 0.031],
    [0.191, 0],
  ];
  const heightKeys = [
    [-0.076, 0.004],
    [-0.07, 0.046],
    [-0.056, 0.079],
    [-0.018, 0.093],
    [0.023, 0.096],
    [0.061, 0.075],
    [0.105, 0.047],
    [0.137, 0.038],
    [0.16, 0.032],
    [0.184, 0.019],
    [0.191, 0.002],
  ];
  for (const side of [-1, 1]) {
    const offset = (z) =>
      side * (0.104 + z * 0.074 - 0.01 * smooth((z - 0.12) / 0.07));
    const width = (z) =>
      Math.max(0.00001, interpolate(widthKeys, z)) * (heel ? 0.89 : 1);
    const lift = (z) =>
      0.014 * smooth((z - 0.12) / 0.071) +
      (heel ? 0.062 * smooth((0.122 - z) / 0.12) : 0);
    const bottom = (z) => lift(z) + 0.005;
    const y = (z) => bottom(z) + soleY * (1 - 0.3 * smooth((z - 0.04) / 0.142));
    const zAt = (t) => -0.076 + 0.267 * (1 - Math.cos(Math.PI * t)) * 0.5;
    const sole = (z, s, layer = 1) =>
      V(offset(z) + width(z) * s, bottom(z) + layer * (y(z) - bottom(z)), z);
    add(
      patch(18, 64, (u, v) => sole(zAt(v), u * 2 - 1, 0)),
      tread,
    );
    add(
      patch(18, 64, (u, v) => sole(zAt(v), u * 2 - 1)),
      rubber,
    );
    for (const sign of [-1, 1]) {
      add(
        patch(5, 72, (u, v) =>
          sole(zAt(v), sign * (1 + 0.029 * Math.sin(u * Math.PI)), u),
        ),
        rubber,
      );
      pipe((t) => sole(zAt(t), sign, 0.12), tread, 0.0032, 54);
      pipe((t) => sole(zAt(t), sign, 0.84), piping, 0.0013, 56);
      if (sport || boot)
        for (let i = 0; i < 10; i++) {
          const z = 0.05 + i * 0.011;
          pipe(
            (t) => sole(z + t * 0.002, sign * 1.028, 0.19 + t * 0.35),
            piping,
            0.0009,
            4,
          );
        }
    }
    for (let i = 0; i < 18; i++) {
      const z = -0.063 + i * 0.0133;
      if (!heel || z > 0.082)
        box(
          offset(z),
          bottom(z) - 0.0018,
          z,
          width(z) * 1.83,
          0.005,
          0.007,
          tread,
        );
    }
    if (heel) {
      const peg = new T.CylinderGeometry(0.021, 0.008, 0.067, 18);
      add(peg.translate(offset(-0.044), 0.035, -0.044), trim);
      box(offset(-0.044), 0.004, -0.044, 0.018, 0.006, 0.019, tread);
    }
    if (open) {
      // Follow the actual toe arc with a shaped footbed and lifted straps.
      const strap = (z, d, slant, m) =>
        add(
          patch(30, 8, (u, v) => {
            const a = (u - 0.5) * Math.PI,
              zz = z + d * v + slant * side * Math.sin(a);
            return V(
              offset(zz) + width(zz) * 0.92 * Math.sin(a),
              y(zz) +
                0.001 +
                Math.cos(a) * (0.037 + 0.053 * clamp((0.139 - zz) / 0.099)),
              zz,
            );
          }),
          m,
        );
      if (!/flip|slide|slipper/.test(name)) {
        const heelBand = (a, h) =>
          V(
            side * 0.104 + Math.sin(a) * 0.045,
            0.062 + h * 0.019 + 0.009 * Math.cos(a),
            -0.011 + Math.cos(a) * 0.051,
          );
        add(
          patch(32, 4, (u, v) => heelBand(Math.PI * (0.42 + 1.16 * u), v)),
          base,
        );
        for (const sign of [-1, 1])
          pipe(
            (t) =>
              V(
                side * 0.104 + 0.044 * sign,
                0.025 + 0.05 * t,
                -0.024 + 0.012 * t,
              ),
            trim,
            0.006,
          );
      }
      if (/flip/.test(name)) {
        for (const sign of [-1, 1])
          pipe(
            (t) =>
              V(
                offset(0.15 - 0.105 * t) + sign * t * 0.046,
                0.06 - 0.032 * t * t,
                0.15 - 0.105 * t,
              ),
            base,
            0.0075,
          );
      } else if (/slide|slipper/.test(name)) strap(0.047, 0.07, 0, base);
      else {
        strap(0.097, 0.032, 0.01, base);
        strap(0.024, 0.033, -0.012, sidewall);
        strap(0.005, 0.016, 0.012, base);
      }
      continue;
    }
    const roof = (z, u, relief = 0) => {
      const a = (u * Math.PI) / 2,
        scale = heel || loafer ? 0.81 : 1;
      const h = interpolate(heightKeys, z) * scale;
      return V(
        offset(z) + Math.sin(a) * (width(z) * 0.95 + relief),
        y(z) + Math.pow(Math.max(0, Math.cos(a)), 0.69) * (h + relief),
        z,
      );
    };
    add(
      patch(40, 78, (u, v) => roof(zAt(v), u * 2 - 1)),
      base,
    );
    // Padded ankle collar or a higher, stitched boot shaft.
    const upperY = boot ? 0.211 : high ? 0.158 : loafer ? 0.081 : 0.11;
    const collar = (a, t) => {
      const r = 0.047 + (high ? 0.004 : 0) + 0.002 * Math.sin(t * Math.PI);
      return V(
        side * 0.104 + r * Math.sin(a),
        0.04 + t * (upperY - 0.04 + 0.006 * Math.cos(a * 2)),
        -0.009 + (0.058 - 0.004 * t) * Math.cos(a),
      );
    };
    add(
      patch(52, 18, (u, v) => collar(Math.PI * 2 * u, v)),
      trim,
    );
    pipe((t) => collar(Math.PI * 2 * t, 1), sidewall, 0.0038, 52);
    if (boot || high)
      pipe((t) => collar(Math.PI * 2 * t, 0.83), piping, 0.0012, 52);
    const seam0 = loafer ? 0.075 : 0.113;
    add(
      patch(32, 18, (u, v) =>
        roof(
          seam0 + (0.191 - seam0) * v,
          u * 2 - 1,
          0.0011 * (1 - smooth((v - 0.9) / 0.1)),
        ),
      ),
      trim,
    );
    pipe((t) => roof(seam0, t * 1.86 - 0.93, 0.002), piping, 0.00096);
    if (loafer || heel) {
      if (/loafer/.test(name))
        add(
          patch(26, 5, (u, v) =>
            roof(0.062 + 0.025 * v, (u * 2 - 1) * 0.87, 0.003),
          ),
          sidewall,
        );
      continue;
    }
    if (sport) {
      for (let j = 0; j < 3; j++)
        for (let i = -3; i <= 3; i++) {
          const pt = roof(
            0.131 + j * 0.011,
            (i + (j % 2) * 0.35) * 0.095,
            0.0016,
          );
          add(
            new T.SphereGeometry(0.00155, 6, 5).translate(pt.x, pt.y, pt.z),
            tread,
          );
        }
    }
    for (const sign of [-1, 1]) {
      // Stitched lateral reinforcement.
      const panel = (u, v) =>
        roof(
          -0.048 + u * 0.15,
          sign *
            (0.81 - 0.31 * v + 0.045 * Math.sin(u * Math.PI * 3) + 0.06 * u),
          0.0025,
        );
      add(patch(26, 6, panel), sport ? sidewall : trim);
      pipe((t) => panel(t, 0.06), piping, 0.00083);
      pipe((t) => panel(t, 0.93), piping, 0.00083);
    }
    // Tongue, raised eyestays, metal eyelet rims and diagonal lace crossings
    const throat = (z, u) => roof(z, u, 0.005);
    add(
      patch(18, 18, (u, v) => throat(0.025 + 0.085 * v, (u * 2 - 1) * 0.284)),
      trim,
    );
    const laceStart = 0.042,
      step = 0.014;
    for (let i = 0; i < 5; i++) {
      const z = laceStart + i * step;
      for (const sign of [-1, 1]) {
        const eye = throat(z, sign * 0.263);
        const ring = new T.TorusGeometry(0.0037, 0.0011, 6, 12);
        ring.rotateX(-0.92);
        ring.rotateZ(-sign * 0.42);
        add(ring.translate(eye.x, eye.y, eye.z), metal);
        if (i < 4)
          pipe(
            (t) => {
              const point = throat(z + step * t, sign * 0.263 * (1 - 2 * t));
              point.y +=
                (0.004 + (sign === 1 ? 0.002 : 0)) * Math.sin(Math.PI * t);
              return point;
            },
            lace,
            0.0019,
            12,
          );
      }
    }
    pipe((t) => throat(0.101, (2 * t - 1) * 0.255), lace, 0.002);
    if (high)
      for (let i = 0; i < (boot ? 5 : 2); i++) {
        const h = 0.12 + i * 0.016;
        pipe(
          (t) =>
            V(
              side * 0.104 + (t - 0.5) * 0.051,
              h + 0.004 * t,
              0.042 + 0.008 * Math.sin(Math.PI * t),
            ),
          lace,
          0.002,
        );
      }
    box(0.104 * side, upperY - 0.01, -0.066, 0.024, 0.032, 0.006, sidewall);
  }
  for (const [m, geos] of batches) {
    const g = mergeGeometries(geos);
    geos.forEach((x) => x.dispose());
    resources.add(g);
    const mesh = new T.Mesh(g, m);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.name = "footwear";
    group.add(mesh);
  }
}
