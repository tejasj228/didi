// Dimensions in metres on the 1.81 m studio form. Explicit overrides survive outfit changes.
export const legLengths = ["Short", "Knee", "Capri", "Ankle", "Full"];
export const sleeves = [
  "Sleeveless",
  "Short",
  "Elbow",
  "Three-quarter",
  "Long",
];
export const carries = ["Hand", "Shoulder", "Crossbody", "Back"];
export const isDress = (p) =>
  p?.category === "Top" && /dress|gown/i.test(p.subCategory || p.name);
export const isBag = (p) =>
  p?.category === "Accessory" &&
  /bag|backpack|rucksack|purse|tote|clutch|satchel/i.test(
    p.subCategory || p.name,
  );
export const isSkirt = (p) =>
  p?.category === "Bottom" && /skirt/i.test(p.subCategory || p.name);
export const capriRE =
  /\b(?:ca?pri[sz]?|ka?pri[sz]?|kepri[sz]?|cepri[sz]?|pedal pushers?|clamdiggers?|culottes?|three[ -]?quarter|mid[ -]?calf|3\s*[\/⁄]\s*4|¾|cropped)\b/i;
export function garmentText(p) {
  if (!p) return "";
  const sub = p.subCategory?.trim(),
    name = p.name?.trim() || "";
  // Allow a custom name to clarify a generic subtype without overriding a corrected subtype with a stale auto-name.
  return (
    !sub ||
    /^(pants|bottoms?|trousers|leggings|jeans|top|shoes|accessory|bag)$/i.test(
      sub,
    )
      ? [sub, name].join(" ")
      : sub
  ).toLowerCase();
}
export function lengthOf(p) {
  const txt = garmentText(p);
  if (legLengths.includes(p?.lengthFit)) return p.lengthFit;
  if (/ankle|7\/8/.test(txt)) return "Ankle";
  if (capriRE.test(txt) || txt.includes("¾")) return "Capri";
  if (/bermuda|knee/.test(txt)) return "Knee";
  if (/short|jort|mini/.test(txt)) return "Short";
  if (/maxi/.test(txt)) return "Ankle";
  if (/midi/.test(txt)) return "Capri";
  if (isDress(p) || isSkirt(p)) return "Knee";
  return "Full";
}
export function sleeveOf(p) {
  if (sleeves.includes(p?.sleeveFit)) return p.sleeveFit;
  const t = garmentText(p);
  if (/tank|sleeveless|cami/.test(t)) return "Sleeveless";
  if (/3\/4|three[ -]?quarter/.test(t)) return "Three-quarter";
  if (/short.sleeve/.test(t)) return "Short";
  return p?.category === "Outerwear" ||
    /sweater|hoodie|sweatshirt|button|blouse|cardigan|jacket|coat|long/.test(t)
    ? "Long"
    : "Short";
}
export function carryOf(p) {
  if (carries.includes(p?.carryFit)) return p.carryFit;
  const t = garmentText(p);
  if (/backpack|rucksack/.test(t)) return "Back";
  if (/shoulder|hobo/.test(t)) return "Shoulder";
  if (/cross[ -]?body|side[ -]?bag|messenger|sling/.test(t)) return "Crossbody";
  return "Hand";
}
export function hemHeight(p, boot = false) {
  const k = lengthOf(p);
  return (
    isDress(p) || isSkirt(p)
      ? { Short: 0.63, Knee: 0.465, Capri: 0.315, Ankle: 0.16, Full: 0.077 }
      : {
          Short: 0.594,
          Knee: 0.475,
          Capri: 0.321,
          Ankle: 0.167,
          Full: boot ? 0.202 : 0.102,
        }
  )[k];
}
export function photoLength(cloth, leg, shoe) {
  if (!cloth || cloth.h < 0.18) return null;
  const below = leg && leg.maxY - cloth.maxY;
  const end = Math.max(leg?.maxY || 0, shoe?.minY || 0);
  if (below > 0.048 && leg.minY >= cloth.minY + cloth.h * 0.55) {
    const ratio = cloth.h / (cloth.h + end - cloth.maxY);
    if (ratio < 0.5) return "Short";
    if (ratio < 0.643) return "Knee";
    if (ratio < 0.805) return "Capri";
    if (ratio < 0.95) return "Ankle";
  }
  return shoe && shoe.minY - cloth.maxY < 0.046 ? "Full" : null;
}
export function colorHex(p, palette) {
  if (
    p?.fabricRGB?.length === 3 &&
    (p.customColor || !p.detectedColor || p.detectedColor === p.colorName)
  )
    return (
      "#" +
      p.fabricRGB
        .map((v) =>
          Math.max(0, Math.min(255, Math.round(v)))
            .toString(16)
            .padStart(2, "0"),
        )
        .join("")
    );
  return palette[p?.colorName]?.hex || "#b6b5bb";
}
