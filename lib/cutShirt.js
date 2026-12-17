import * as T from "three";
import { palette } from "./engine";
import { colorHex, garmentText, sleeveOf } from "./garment";
import { grain, trimColor } from "./textile";

const { lerp, clamp, smoothstep } = T.MathUtils;
const pi = Math.PI,
  sin = Math.sin,
  cos = Math.cos;
const V = (...xyz) => new T.Vector3(...xyz);
const fade = (a, b, v) => smoothstep((v - a) / (b - a), 0, 1);
const blend = (a, b, r) => a.clone().lerp(b, r);

// One texture repeat has the same physical dimensions on every pattern
// piece. Cotton yarns run continuously through the placket, cuffs and collar.
const REPEAT = 0.256;
function clothTexture(p) {
  const cnv = document.createElement("canvas");
  cnv.width = cnv.height = 1024;
  const ctx = cnv.getContext("2d");
  const primary = new T.Color(colorHex(p, palette));
  const checked = p.pattern === "Checked",
    striped = p.pattern === "Striped";
  const contrast = new T.Color(
    trimColor(p, primary.getHSL({}).l < 0.3 ? "#EEE9DC" : "#1E263C"),
  );
  let dark = primary,
    light = contrast;
  if (
    !p.customColor &&
    p.threadColors?.length === 2 &&
    p.secondaryColor === p.detectedSecondary
  ) {
    const [a, b] = p.threadColors.map(
      (c) => new T.Color("rgb(" + c.join(",") + ")"),
    );
    dark = a.multiplyScalar(0.74);
    light = b.lerp(new T.Color("#FAF6EF"), 0.31);
  } else if (dark.getHSL({}).l > light.getHSL({}).l) {
    dark = contrast;
    light = primary;
  }
  const tone = (c) => "#" + c.getHexString();
  ctx.fillStyle = tone(primary);
  ctx.fillRect(0, 0, 1024, 1024);
  if (checked) {
    ctx.fillStyle = tone(light);
    ctx.fillRect(0, 0, 1024, 1024);
    // Floating warp and weft bands, narrow overchecks and double pinstripes.
    for (let dir = 0; dir < 2; dir++) {
      ctx.save();
      if (dir) ctx.transform(0, 1, 1, 0, 0, 0);
      for (let i = 0; i < 1024; i += 128) {
        for (const [off, w, a] of [
          [0, 43, 0.65],
          [3, 28, 0.23],
          [50, 6, 0.67],
          [63, 2, 0.94],
          [96, 3, 0.75],
          [105, 6, 0.56],
          [123, 3, 0.88],
        ]) {
          ctx.globalAlpha = a;
          ctx.fillStyle = tone(dark);
          ctx.fillRect(i + off, 0, w, 1024);
        }
        ctx.fillStyle = tone(light);
        ctx.globalAlpha = 0.47;
        ctx.fillRect(i + 16, 0, 3, 1024);
        ctx.fillRect(i + 23, 0, 2, 1024);
      }
      ctx.restore();
    }
  } else if (striped) {
    ctx.fillStyle = tone(contrast);
    for (let y = 0; y < 1024; y += 128) ctx.fillRect(0, y, 1024, 37);
  }
  // A subtle physical thread surface holds up under close inspection.
  const im = ctx.getImageData(0, 0, 1024, 1024);
  const bytes = im.data;
  let seed = 14;
  for (let i = 0; i < bytes.length; i += 4) {
    seed = (1664525 * seed + 1013904223) >>> 0;
    const x = (i >> 2) & 1023,
      y = i >> 12;
    const noise =
      (seed / 4294967296 - 0.5) * 10 +
      ((x ^ y) & 2 ? 3 : -3) +
      ((x + y) % 8 < 2 ? 1 : -1);
    for (let j = 0; j < 3; j++) bytes[i + j] += noise;
  }
  ctx.putImageData(im, 0, 0);
  const tex = new T.CanvasTexture(cnv);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.colorSpace = T.SRGBColorSpace;
  tex.anisotropy = 12;
  return tex;
}

function surface(nx, ny, fn, uv) {
  const pos = [],
    uvs = [],
    idx = [];
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const u = i / nx,
        v = j / ny,
        p = fn(u, v);
      pos.push(...p.toArray());
      const [s, t] = uv(p, u, v);
      uvs.push(s / REPEAT, t / REPEAT);
      if (i && j) {
        const n = j * (nx + 1) + i,
          a = n - nx - 2;
        idx.push(a, a + 1, n, a, n, n - 1);
      }
    }
  const g = new T.BufferGeometry();
  g.setIndex(idx);
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new T.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return g;
}

export function addShirt(group, p, hasOuter, draw, dispose) {
  const text = garmentText(p),
    cut = sleeveOf(p);
  const polo = /polo/.test(text);
  const shirt = polo || /button|blouse|oxford|dress shirt/.test(text);
  const checked = p.pattern === "Checked" || p.pattern === "Striped";
  const cropped = /crop/.test(text);
  const y0 = cropped ? 1.092 : shirt && !polo ? 0.87 : 0.922;
  const ease = hasOuter ? 0.003 : 0.012;
  const tex = clothTexture(p);
  dispose.add(tex);
  const cloth = new T.MeshStandardMaterial({
    map: tex,
    roughness: 0.89,
    side: T.DoubleSide,
    bumpMap: grain(polo ? "knit" : "cotton"),
    bumpScale: 0.00053,
  });
  const edge = cloth.clone();
  edge.color.setScalar(0.81);
  const seam = new T.MeshStandardMaterial({
    color: new T.Color(colorHex(p, palette)).multiplyScalar(0.59),
    roughness: 0.92,
  });
  const cotton = new T.MeshStandardMaterial({
    color: checked
      ? "#C1BDBC"
      : new T.Color(colorHex(p, palette)).multiplyScalar(1.16),
    roughness: 0.95,
  });
  const motherPearl = new T.MeshPhysicalMaterial({
    color: "#DAD8CC",
    clearcoat: 0.42,
    roughness: 0.38,
  });
  for (const m of [cloth, edge, seam, cotton, motherPearl]) dispose.add(m);
  function add(geometry, mat = cloth) {
    dispose.add(geometry);
    const mesh = new T.Mesh(geometry, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }
  const line = (fn, mat = seam, r = 0.00075, segments = 44) => {
    const path = Array.from({ length: segments + 1 }, (_, i) =>
      fn(i / segments),
    );
    return add(
      new T.TubeGeometry(new T.CatmullRomCurve3(path), segments, r, 5, false),
      mat,
    );
  };
  // Width and depth of a relaxed cut. The armholes, neckline, chest and
  // shirttails share this surface so details follow the folds beneath them.
  const neckY = 1.483;
  const body = (a, y, lift = 0) => {
    const s = sin(a),
      c = cos(a),
      zFront = Math.max(0, c),
      hip = fade(1.12, 0.9, y);
    const waist = fade(1.3, 1.091, y);
    const shoulder = fade(1.385, 1.489, y),
      crown = fade(1.427, 1.487, y);
    const width =
      0.188 + ease - 0.019 * waist + 0.029 * hip + 0.004 * fade(1.22, 1.385, y);
    const w = lerp(width, 0.074, shoulder * 0.45 + crown * 0.55);
    const depth =
      0.119 +
      ease -
      0.016 * waist +
      0.016 * hip +
      0.009 * zFront +
      (hasOuter ? 0.009 * waist : 0);
    const rear = Math.max(0, -c);
    const z0 =
      lerp(depth, 0.068, fade(1.301, 1.485, y)) +
      0.038 * hip * rear +
      0.009 * hip * zFront;
    const lower = fade(1.3, 1.035, y);
    const relaxed = hasOuter ? 0.47 : 1;
    const ripple =
      relaxed *
      (0.004 * sin(11 * a + y * 3) +
        0.0024 * sin(18 * a - y * 4) +
        0.0017 * cos(27 * a + 8 * y)) *
      lower;
    const knot =
      relaxed *
      0.0048 *
      sin(55 * y + 11 * Math.abs(s)) *
      s ** 4 *
      Math.exp(-(((y - 1.237) / 0.116) ** 2));
    const drape =
      relaxed *
      0.0046 *
      sin(15 * a + y * 9) *
      fade(0.18, 0.7, Math.abs(s)) *
      fade(1.43, 1.27, y);
    const extra = ripple + knot + drape + lift;
    return V((w + extra) * s, y, -0.004 + c * (z0 + extra));
  };
  const hem = (a) =>
    y0 + (shirt && !polo ? 0.043 : 0.009) * sin(a) ** 4 + 0.0021 * cos(5 * a);
  const gap = (y) =>
    shirt
      ? Math.asin(clamp(((y - 1.357) * 0.411) / body(pi / 2, y).x, 0, 0.89))
      : 0;
  const neckDrop = (a, y) =>
    shirt ? 0 : 0.047 * Math.max(0, cos(a)) ** 2 * fade(1.356, neckY, y);
  const shell = (u, t, offset = 0) => {
    const y = lerp(hem(2 * pi * u), neckY, t);
    const a = lerp(gap(y), 2 * pi - gap(y), u);
    const q = body(a, y, offset);
    const drop = neckDrop(a, y);
    q.y -= drop;
    q.z += 0.83 * drop;
    return q;
  };
  const woven = (pt, u) => [pt.x * (pt.z > 0 ? 1 : -1), pt.y];
  const panelUV = (pt, u, v) => {
    const x = u * 2 * pi;
    return [
      u * 4 * REPEAT -
        0.012 * sin(2 * x) +
        0.003 * cos(x + 0.5) * sin(pt.y * 10),
      pt.y,
    ];
  };
  const bodyGeometry = surface(144, 100, (u, t) => shell(u, t), panelUV);
  add(bodyGeometry);
  // Apply a photograph only where a print has enough pixels. No upscaling
  // of a blurry thumbnail or of the wearer, background, or neckline.
  if (
    !checked &&
    p.panel &&
    !p.customColor &&
    p.observedCategory === p.category &&
    p.observedPattern === p.pattern &&
    p.detectedColor === p.colorName &&
    p.detectedSecondary === p.secondaryColor
  ) {
    const img = new Image();
    img.onload = () => {
      if (img.width < 118 || img.height < 143) return;
      const cnv = document.createElement("canvas");
      cnv.width = cnv.height = 1024;
      const ctx = cnv.getContext("2d");
      ctx.drawImage(
        img,
        img.width * 0.18,
        img.height * 0.09,
        img.width * 0.64,
        img.height * 0.83,
        0,
        0,
        1024,
        1024,
      );
      const pixels = ctx.getImageData(0, 0, 1024, 1024);
      for (let x = 0; x < 1024; x++)
        for (let y = 0; y < 1024; y++) {
          const index = 4 * (1024 * y + x);
          pixels.data[index + 3] *= fade(
            0,
            135,
            Math.min(x, 1023 - x, y, 1023 - y),
          );
        }
      ctx.putImageData(pixels, 0, 0);
      const art = new T.CanvasTexture(cnv);
      art.colorSpace = T.SRGBColorSpace;
      art.anisotropy = 12;
      const overlay = new T.MeshStandardMaterial({
        map: art,
        transparent: true,
        depthWrite: false,
        roughness: 0.88,
        side: T.FrontSide,
      });
      const arc = clamp(
        ((1.38 - y0) * 0.64 * img.width) / (0.83 * img.height * 0.194),
        1.56,
        1.94,
      );
      const print = surface(
        68,
        72,
        (u, v) =>
          body(Math.asin((u - 0.5) * arc), lerp(y0 + 0.025, 1.405, v), 0.001),
        (_, u, v) => [u * REPEAT, v * REPEAT],
      );
      dispose.add(art);
      dispose.add(overlay);
      add(print, overlay);
      draw();
    };
    img.src = p.panel;
    dispose.add({
      dispose: () => {
        img.onload = null;
      },
    });
  }
  // Continuous turned bottom edge with two rows of thread.
  for (const h of [0.006, 0.011])
    line(
      (t) => body(2 * pi * t, hem(2 * pi * t) + h, 0.0007),
      cotton,
      0.00052,
      150,
    );
  if (shirt) {
    const bottom = polo ? 1.275 : hem(0),
      placket = (u, t) => {
        const y = lerp(bottom, 1.367, t),
          a = ((u - 0.5) * 0.029) / body(pi / 2, y).x;
        return body(a, y, 0.0018 + 0.0015 * sin(pi * u));
      };
    add(surface(10, 55, placket, woven), edge);
    for (const x of [0.056, 0.94]) line((t) => placket(x, t), cotton, 0.00063);
    for (let y = 1.344; y > bottom + 0.009; y -= polo ? 0.051 : 0.083) {
      const b = body(0, y, 0.0042);
      const button = add(
        new T.CylinderGeometry(0.0057, 0.0059, 0.002, 22),
        motherPearl,
      );
      button.rotation.x = pi / 2;
      button.position.copy(b);
      const rim = add(new T.TorusGeometry(0.0046, 0.00062, 6, 24), motherPearl);
      rim.position.copy(b);
      rim.position.z += 0.001;
      for (const x of [-0.0016, 0.0016]) {
        const hole = add(new T.CircleGeometry(0.00085, 8), seam);
        hole.position.copy(b);
        hole.position.z += 0.0012;
        hole.position.x += x;
      }
    }
    // Stand and turn-over collar. Each leaf folds down from the same neck
    // curve and lies over the chest along a curved stitched edge.
    const stand = (u, v) => {
      const a = lerp(gap(neckY), pi * 2 - gap(neckY), u);
      const base = body(a, neckY);
      return base.lerp(
        V(0.065 * sin(a), 1.518 - 0.01 * cos(a), -0.004 + 0.06 * cos(a)),
        v,
      );
    };
    add(
      surface(70, 10, stand, (pt, u, v) => [u * 0.331, v * 0.038]),
      edge,
    );
    for (const side of [-1, 1]) {
      const lapel = (u, v) => {
        const hi = stand(side === 1 ? u * 0.32 : 1 - u * 0.32, 1);
        const low = body(
          side * lerp(0.4, 2.55, u),
          1.382 + 0.078 * fade(0, 0.38, u),
          0.008,
        );
        low.x += side * 0.004 * sin(u * pi);
        const pt = hi.lerp(low, v);
        pt.x += side * 0.017 * sin(pi * v) * (0.3 + 0.7 * u);
        pt.z += 0.023 * cos(2.45 * u) * sin(pi * v);
        return pt;
      };
      add(
        surface(40, 16, lapel, (_, u, v) => [u * 0.166, v * 0.091]),
        cloth,
      );
      line((u) => lapel(u, 1), seam, 0.0013);
      line((u) => lapel(u, 0.96), cotton, 0.00068);
      line((v) => lapel(0, v), seam, 0.0011);
      const trim = (u, v) => {
        const y = lerp(1.359, neckY, v);
        return body(
          side * (gap(y) + 0.093 * u),
          y,
          0.0015 + sin(pi * u) * 0.001,
        );
      };
      add(surface(9, 27, trim, woven), edge);
      line((v) => trim(0.8, v), cotton, 0.00054);
    }
    if (!polo && !hasOuter) {
      const pocket = (u, v) => {
        const y = lerp(1.138 + 0.016 * Math.abs(2 * u - 1), 1.251, v);
        const a = 0.249 + u * 0.616;
        return body(a, y, 0.0027 + 0.0035 * sin(pi * u) * v);
      };
      add(
        surface(26, 25, pocket, (q, u) => [q.x * 0.85, q.y]),
        cloth,
      );
      for (const v of [0, 0.908, 0.99])
        line(
          (u) => pocket(u, v),
          v > 0.95 ? seam : cotton,
          v > 0.95 ? 0.0017 : 0.00072,
        );
      for (const u of [0, 1]) line((v) => pocket(u, v), cotton, 0.00073);
    }
  } else {
    const rib = (u, v) => {
      const pt = shell(u, 1 - v * 0.031, 0.0018);
      pt.y += 0.003 * (1 - v);
      return pt;
    };
    add(
      surface(104, 6, rib, (_, u, v) => [u * 0.48, v * 0.019]),
      edge,
    );
    line((t) => rib(t, 0), seam, 0.0024, 120);
    line((t) => rib(t, 0.95), cotton, 0.00068, 120);
  }
  // Tailored sleeve caps are sewn into the armhole along a tilted ellipse.
  // This avoids the double-cuff and ball joint of intersecting capped tubes.
  if (hasOuter) return;
  for (const side of [-1, 1]) {
    const armhole = (a) =>
      body(side * (pi * 0.5 - 0.685 * sin(a)), 1.326 + 0.092 * cos(a), 0.0007);
    if (cut === "Sleeveless") {
      line((u) => armhole(u * 2 * pi), edge, 0.0035, 86);
      continue;
    }
    const end = {
      Short: 1.151,
      Elbow: 1.076,
      "Three-quarter": 0.941,
      Long: 0.816,
    }[cut];
    const span = 1.418 - end;
    const sleeve = (u, t, offset = 0) => {
      const a = pi * 2 * u;
      const start = armhole(a);
      // Anchor each section on the bent arm, with about 12 mm of ease.
      // The sleeve cap starts at the shoulder seam and eases into the bicep.
      const y = lerp(start.y, end + 0.011 * cos(a), t);
      const aboveElbow = fade(1.085, 1.4, y);
      const x = 0.261 - 0.061 * aboveElbow + 0.026 * fade(1.085, 0.81, y);
      const z = -0.022 + 0.013 * aboveElbow + 0.062 * fade(1.085, 0.81, y);
      const taper = fade(1.115, 0.81, y);
      const wrinkle =
        0.0026 * sin(y * 56 + 4 * a) * Math.exp(-(((y - 1.09) / 0.083) ** 2)) +
        0.0012 * sin(7 * a + 5 * y);
      const r =
        0.047 +
        0.003 * aboveElbow -
        0.013 * taper +
        (shirt ? 0.001 : 0) +
        wrinkle +
        offset;
      const dest = V(side * (x + r * cos(a)), y, z + (r + 0.004) * sin(a));
      const phase = clamp((t * span) / 0.157, 0, 1);
      const q = 1 - (1 - phase) ** (1.35 + Math.max(0, cos(a)) * 0.73);
      const pt = blend(start, dest, q);
      pt.y = y;
      return pt;
    };
    const sleeveUV = (q, u, t) => [u * 0.373, q.y - 0.022 * cos(pi * 2 * u)];
    add(surface(72, 47, sleeve, sleeveUV));
    line((u) => sleeve(u, 0.002), seam, 0.001, 80);
    const cuff = 1 - (cut === "Long" ? 0.056 : 0.019) / span;
    add(
      surface(
        72,
        8,
        (u, t) => sleeve(u, lerp(cuff, 1, t), 0.0019),
        (pt, u, v) => sleeveUV(pt, u, lerp(cuff, 1, v)),
      ),
      cloth,
    );
    for (const t of [cuff + 0.004, 0.988])
      line((u) => sleeve(u, t, 0.0023), cotton, 0.00074, 90);
  }
}
