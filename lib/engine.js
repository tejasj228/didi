import { isDress } from "./garment.js";
export const cats = ["Top", "Bottom", "Outerwear", "Shoes", "Accessory"],
  occasions = ["Casual", "Smart Casual", "Work", "Date Night", "Athleisure"],
  weather = ["Warm", "Mild", "Cool"];

export const palette = Object.fromEntries(
  "Black:292436 White:fffdf8 Cream:f4e3bf Grey:98959f Beige:d3b693 Brown:865039 Navy:293766 Blue:709fe3 Olive:858749 Green:419961 Mint:8de1bc Purple:8853ee Pink:ff9cbf Red:e44545 Orange:f48238 Gold:f7bd31 Yellow:ffde44 Burgundy:702740 Teal:267e81 Sky_blue:a6d8ef"
    .split(" ")
    .map((v, i) => {
      const [k, h] = v.split(":");
      return [
        k.replace("_", " "),
        {
          hex: "#" + h,
          temp:
            i < 7
              ? "neutral"
              : [7, 9, 10, 11, 18, 19].includes(i)
                ? "cool"
                : "warm",
        },
      ];
    }),
);

export const colors = Object.keys(palette);

export function dominant(data) {
  const hist = new Uint32Array(512);
  let max = 0,
    b = 0;
  for (let i = 0; i < data.length; i += 4) {
    const k = (data[i] >> 5) * 64 + (data[i + 1] >> 5) * 8 + (data[i + 2] >> 5);
    if (++hist[k] > max) {
      max = hist[k];
      b = k;
    }
  }
  const dist = (k) =>
    [6, 3, 0].reduce(
      (s, n, i) =>
        s +
        (((b >> n) & 7) * 32 +
          16 -
          parseInt(palette[k].hex.slice(i * 2 + 1, i * 2 + 3), 16)) **
          2,
      0,
    );
  return [...colors].sort((a, b) => dist(a) - dist(b))[0];
}

export async function compress(file) {
  const img = await createImageBitmap(file),
    scale = Math.min(1, 480 / Math.max(img.width, img.height)),
    c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.width * scale));
  c.height = Math.max(1, Math.round(img.height * scale));
  const ctx = c.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  let source;
  if (Math.max(img.width, img.height) > 480) {
    const q = Math.min(1, 1440 / Math.max(img.width, img.height));
    const hd = document.createElement("canvas");
    hd.width = Math.max(1, Math.round(img.width * q));
    hd.height = Math.max(1, Math.round(img.height * q));
    const high = hd.getContext("2d");
    high.fillStyle = "#fff";
    high.fillRect(0, 0, hd.width, hd.height);
    high.drawImage(img, 0, 0, hd.width, hd.height);
    source = hd.toDataURL("image/jpeg", 0.94);
  }
  img.close();
  const colorName = dominant(
    ctx.getImageData(
      c.width * 0.2,
      c.height * 0.2,
      Math.max(1, c.width * 0.6),
      Math.max(1, c.height * 0.6),
    ).data,
  );
  return {
    id: crypto.randomUUID(),
    source,
    photo: c.toDataURL("image/jpeg", 0.78),
    name: file.name.replace(/\.[^.]+$/, ""),
    category:
      cats.find((k) => file.name.toLowerCase().includes(k.toLowerCase())) ||
      "Top",
    colorName,
    secondaryColor: "",
    pattern: "",
    subCategory: "",
    styleNotes: "",
    formality: 2,
    warmth: 2,
    occasions: [],
    wear: [],
  };
}

export function pair(a, b, o) {
  const x = a.colorName,
    y = b.colorName,
    t = palette[x]?.temp || "neutral",
    u = palette[y]?.temp || "neutral";
  const special = [
    "Purple Gold",
    "Gold Purple",
    "Navy Olive",
    "Olive Navy",
  ].includes(x + " " + y);
  const reason = special
    ? "Complementary contrast"
    : x === y
      ? "Tonal layers"
      : t === "neutral" || u === "neutral"
        ? t === u
          ? "Balanced neutrals"
          : "Neutral + accent"
        : t === u
          ? "Related tones"
          : "Mixed tones";
  const score =
    87 +
    (special ? 9 : reason === "Mixed tones" ? -10 : 5) -
    Math.abs(a.formality - b.formality) * 9 +
    [a, b].filter((p) => p.occasions?.includes(o)).length * 2;
  return { score: Math.min(100, score), reason };
}

export function matches(a, items, o) {
  return items
    .filter(
      (b) =>
        a.category !== b.category &&
        !(isDress(a) && b.category === "Bottom") &&
        !(isDress(b) && a.category === "Bottom") &&
        Math.abs(a.formality - b.formality) <= 1,
    )
    .map((b) => ({ ...pair(a, b, o), b }))
    .sort((a, b) => b.score - a.score);
}

export function allowed(p, w) {
  return (
    p.category === "Accessory" ||
    p.category === "Shoes" ||
    w === "Mild" ||
    (w === "Warm" ? p.warmth < 3 : p.warmth > 1)
  );
}

export function outfits(items, o, w, anchor) {
  let best = [],
    count = 0;
  const groups = cats.map((k, i) => {
    const all = items.filter((p) => p.category === k),
      fixed = all.find((p) => p.id === anchor);
    const opts = (fixed ? [fixed] : all).filter((p) => allowed(p, w));
    if (
      !fixed &&
      (i === 4 ||
        (i === 2 && (w !== "Cool" || !all.length)) ||
        (i === 3 && !all.length))
    )
      opts.push(null);
    return opts;
  });
  const bottomPinned = items.some(
    (p) => p.id === anchor && p.category === "Bottom",
  );
  const product = (lo, hi) => {
    const valid = (p) => !p || (p.formality >= lo && p.formality <= hi);
    const tops = groups[0].filter(valid);
    const dresses = tops.filter(isDress).length;
    const foundations =
      (tops.length - dresses) * groups[1].filter(valid).length +
      (bottomPinned ? 0 : dresses);
    return groups
      .slice(2)
      .reduce((n, g) => n * g.filter(valid).length, foundations);
  };
  count =
    product(1, 2) +
    product(2, 3) +
    product(3, 4) -
    product(2, 2) -
    product(3, 3);
  const boost = (p) =>
    p
      ? (p.occasions?.includes(o) ? 5 : 0) +
        3 / (1 + (p.wear?.length || 0)) -
        Math.abs(p.formality - [1, 2, 3, 3, 1][occasions.indexOf(o)]) * 2
      : 0;
  const short = groups.map((g) =>
    g
      .sort((a, b) => boost(b) - boost(a))
      .filter(
        (p, i, l) =>
          i < 6 ||
          l.findIndex(
            (q) =>
              q?.formality === p?.formality &&
              Boolean(isDress(q)) === Boolean(isDress(p)),
          ) === i,
      ),
  );
  function walk(i, ps, sum, n, bonus) {
    if (i === 5) {
      const rank = (n ? sum / n : 86) + bonus / ps.length + ps.length * 0.7;
      if (best.length === 40 && rank <= best.at(-1).rank) return;
      const { reason } = ps[1]
        ? pair(ps[0], ps[1], o)
        : { reason: "One-piece outfit" };
      best.push({
        rank,
        pieceIds: ps.map((p) => p.id),
        score: Math.min(99, Math.round(rank)),
        title: ps[1]
          ? ps[0].colorName + " & " + ps[1].colorName.toLowerCase()
          : ps[0].name,
        rationale: !ps[1]
          ? "Wear this dress on its own."
          : "Try the " +
            ps[0].name +
            " with the " +
            ps[1].name +
            " for " +
            reason.toLowerCase() +
            ".",
        stylingTip:
          ps.find((p) => p.styleNotes)?.styleNotes ||
          (isDress(ps[0])
            ? "Try a belt to define the waist."
            : w === "Cool"
              ? "Layer a warm piece over the top."
              : "Try a loose front tuck to define the waist."),
      });
      best.sort((a, b) => b.rank - a.rank);
      best.length = Math.min(best.length, 40);
      return;
    }
    if (i === 1 && isDress(ps[0])) {
      if (!bottomPinned) walk(2, ps, sum, n, bonus);
      return;
    }
    for (const p of short[i]) {
      if (!p) {
        walk(i + 1, ps, sum, n, bonus);
        continue;
      }
      if (ps.some((q) => Math.abs(p.formality - q.formality) > 1)) continue;
      walk(
        i + 1,
        [...ps, p],
        sum + ps.reduce((s, q) => s + pair(p, q, o).score, 0),
        n + ps.length,
        bonus + boost(p),
      );
    }
  }
  if (count) walk(0, [], 0, 0, 0);
  return { best, count };
}

export function sample() {
  return [
    "Purple Varsity jacket",
    "Gold Sunny tee",
    "White Stripe tee",
    "Mint Knit polo",
    "Blue Straight jeans",
    "Black Tailored trousers",
    "Olive Cargo pants",
    "Cream Trench coat",
    "White Court sneakers",
    "Pink Retro trainers",
    "Brown Crossbody bag",
    "Red Mini tote",
  ].map((s, i) => {
    const [colorName, ...words] = s.split(" "),
      category = cats[[2, 0, 0, 0, 1, 1, 1, 2, 3, 3, 4, 4][i]];
    return {
      id: crypto.randomUUID(),
      category,
      colorName,
      name: words.join(" "),
      wear: [],
      warmth: [3, 1, 2, 2, 2, 2, 1, 3, 1, 1, 1, 1][i],
      formality: [2, 1, 2, 3, 2, 3, 1, 3, 2, 1, 3, 2][i],
      subCategory: words.at(-1),
      secondaryColor: "",
      pattern: i === 2 ? "Striped" : "Solid",
      styleNotes: "",
      occasions: [...new Set([occasions[i % 5], occasions[i % 3]])],
    };
  });
}
