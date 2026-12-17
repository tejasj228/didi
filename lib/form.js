import * as T from "three";
import { hemHeight, sleeveOf, isDress, garmentText } from "./garment";

// The static file is the CC0 MakeHuman mesh posed offline by tools/build-form.py.
// Units are 1/16000 m. Normals use the whole mesh even where fabric covers it.
let source;
async function getForm() {
  source ??= fetch("/assets/form-v1.bin")
    .then(async (response) => {
      if (!response.ok) throw Error("Mannequin mesh unavailable");
      const bytes = await response.arrayBuffer();
      const [n, t] = new Uint32Array(bytes, 0, 2);
      if (bytes.byteLength !== 8 + n * 6 + t * 7)
        throw Error("Invalid mannequin mesh");
      const xyz = Float32Array.from(
        new Int16Array(bytes, 8, n * 3),
        (v) => v / 16000,
      );
      const faces = new Uint16Array(bytes, 8 + 6 * n, t * 3);
      const parts = new Uint8Array(bytes, 8 + 6 * n + 6 * t, t);
      const geometry = new T.BufferGeometry();
      geometry.setAttribute("position", new T.BufferAttribute(xyz, 3));
      geometry.setIndex(new T.BufferAttribute(faces, 1));
      geometry.computeVertexNormals();
      return { geometry, parts, faces, xyz };
    })
    .catch((err) => {
      source = null;
      throw err;
    });
  return source;
}
export function mountForm(group, draw, fallback) {
  let current = [],
    closed = false,
    mesh,
    data,
    geometry,
    material;
  const apply = (pieces) => {
    current = pieces;
    if (!mesh) return;
    const { faces, parts, xyz } = data;
    const find = (k) => pieces.find((p) => p.category === k);
    const top = find("Top"),
      bottom = find("Bottom"),
      coat = find("Outerwear"),
      shoe = find("Shoes");
    const hem = isDress(top)
      ? hemHeight(top)
      : bottom
        ? hemHeight(bottom, /boot/.test(garmentText(shoe)))
        : 1;
    const sleeve = coat || top ? sleeveOf(coat || top) : "Sleeveless";
    const limit = {
      Long: 0.89,
      "Three-quarter": 1.045,
      Elbow: 1.16,
      Short: 1.275,
      Sleeveless: 2,
    }[sleeve];
    const footwear = garmentText(shoe);
    const open = !!shoe && /sandal|slide|flip|slipper/.test(footwear);
    const heel = !!shoe && /heel|pump/.test(footwear);
    // Return to the original pose on every swap. Seat toes over the footbed
    // and raise the ankle inside the heel cup when needed.
    const pos = geometry.getAttribute("position");
    pos.array.set(xyz);
    if (open || heel) {
      for (let k = 0; k < xyz.length; k += 3) {
        const [x, y, z] = [xyz[k], xyz[k + 1], xyz[k + 2]];
        if (y > 0.23) continue;
        const t = T.MathUtils.smoothstep(0.22 - y, 0, 0.155);
        if (open) {
          pos.array[k] += Math.sign(x) * Math.max(0, z) * 0.145 * t;
          pos.array[k + 1] +=
            (0.011 + 0.007 * T.MathUtils.smoothstep(z, 0.081, 0.112)) * t;
          pos.array[k + 2] += z * 0.54 * t;
        }
        if (heel) pos.array[k + 1] += 0.059 * t;
      }
    }
    pos.needsUpdate = true;
    const filtered = [];
    for (let i = 0; i < faces.length; i += 3) {
      const a = faces[i],
        b = faces[i + 1],
        c = faces[i + 2],
        part = parts[i / 3];
      const y = (xyz[3 * a + 1] + xyz[3 * b + 1] + xyz[3 * c + 1]) / 3;
      // Clip hidden body triangles instead of shrinking visible limbs or relying on depth bias.
      if (
        part === 2 &&
        ((y > hem + 0.045 && y < 0.955) ||
          (shoe && y < (heel ? 0.065 : 0.077) && !open))
      )
        continue;
      if (part === 1 && y > limit) continue;
      if (
        part === 0 &&
        y < 1.32 &&
        y > 0.985 &&
        top &&
        sleeve !== "Sleeveless" &&
        !/crop/.test(garmentText(top))
      )
        continue;
      filtered.push(a, b, c);
    }
    const indices = geometry.getIndex();
    indices.array.set(filtered);
    indices.needsUpdate = true;
    geometry.setDrawRange(0, filtered.length);
    draw();
  };
  getForm()
    .then((result) => {
      if (closed) return;
      data = result;
      geometry = data.geometry.clone();
      material = new T.MeshPhysicalMaterial({
        color: "#DDD6CA",
        roughness: 0.46,
        clearcoat: 0.14,
        clearcoatRoughness: 0.4,
      });
      mesh = new T.Mesh(geometry, material);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
      apply(current);
    })
    .catch((e) => {
      if (!closed) {
        console.warn(e.message);
        fallback();
        draw();
      }
    });
  return {
    apply,
    dispose() {
      closed = true;
      geometry?.dispose();
      material?.dispose();
    },
  };
}
