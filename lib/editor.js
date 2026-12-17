import { shade } from "./shades.js";
import {
  isDress,
  isBag,
  isSkirt,
  garmentText,
  lengthOf,
  sleeveOf,
  carryOf,
  legLengths,
  sleeves,
  carries,
} from "./garment.js";

export function fitOptions(p) {
  const fields = [];
  if (p.category === "Bottom" || isDress(p))
    fields.push(["lengthFit", "Hem", lengthOf(p), legLengths]);
  if (p.category === "Top" || p.category === "Outerwear")
    fields.push(["sleeveFit", "Sleeves", sleeveOf(p), sleeves]);
  if (isBag(p) && !/clutch/i.test(p.subCategory))
    fields.push(["carryFit", "Carry", carryOf(p), carries]);
  return fields;
}

const genericTypes = {
  Top: "top",
  Bottom: "pants",
  Outerwear: "jacket",
  Shoes: "shoes",
  Accessory: "accessory",
};
const fitKeys = ["lengthFit", "sleeveFit", "carryFit"];
const autoName = (p) => [p.colorName, p.subCategory].filter(Boolean).join(" ");

// These are editable styling suggestions. Fit and fabric measurements come
// from the image, while occasion and warmth are inferred from its tags.
function stylingTip(p) {
  const t = garmentText(p),
    length = lengthOf(p),
    sleeve = sleeveOf(p);
  const dark = /Black|Navy|Burgundy|Brown|Olive/.test(p.colorName);
  const neutral = dark
    ? "cream"
    : /Cream|White|Grey|Blue|Sky blue|Beige/.test(p.colorName)
      ? "navy"
      : "charcoal";
  const accent =
    p.secondaryColor && p.secondaryColor !== p.colorName
      ? p.secondaryColor.toLowerCase()
      : neutral;
  const pattern = p.pattern?.toLowerCase();
  if (isDress(p))
    return ["Full", "Ankle"].includes(length)
      ? "Let the long skirt fall freely over low heels. Add a short jacket at the waist."
      : "Try a slim belt at the waist and " + accent + " flats.";
  if (isSkirt(p))
    return (
      "Tuck in a plain " + neutral + " blouse and keep the waistband visible."
    );
  if (p.category === "Bottom") {
    if (length === "Capri")
      return (
        "Show the cropped hem with low-cut shoes and a tucked " +
        neutral +
        " tee."
      );
    if (["Short", "Knee"].includes(length))
      return "Pair with a relaxed " + neutral + " tee and low-top sneakers.";
    if (/legging|jogger/.test(t))
      return "Pair with a longer sweatshirt and low-profile trainers.";
    if (/wide|cargo/.test(t))
      return "Balance the extra volume with a fitted " + neutral + " top.";
    if (/jean|denim/.test(t))
      return (
        "Try a " +
        neutral +
        " shirt and a slim belt. Let the hem just brush the shoes."
      );
    return "Tuck in a " + neutral + " shirt and match the belt to your shoes.";
  }
  if (p.category === "Shoes") {
    if (/boot/.test(t))
      return "Try a straight leg that falls over the boot shaft.";
    if (/heel|pump/.test(t))
      return "Pair with ankle-length trousers or a midi skirt to show the heel.";
    if (/sandals?|slide|flip/.test(t))
      return "Wear with cropped linen trousers or a summer dress.";
    if (/loafer|formal|lace-up/.test(t))
      return "Match the belt to the shoes and keep the trouser hem just above them.";
    return (
      "Try straight " +
      neutral +
      " trousers with a small cuff to show the shoes."
    );
  }
  if (p.category === "Accessory") {
    if (isBag(p)) {
      if (carryOf(p) === "Crossbody")
        return "Adjust the strap so the bag sits just above your hip. Keep the top simple.";
      if (carryOf(p) === "Back")
        return "Set both straps evenly and pair with a short jacket.";
      if (carryOf(p) === "Shoulder")
        return (
          "Wear over one shoulder with a streamlined " + neutral + " jacket."
        );
      return "Carry by hand and echo the bag color in your shoes.";
    }
    if (/belt/.test(t))
      return "Tuck in your shirt to show the buckle and match the belt to your shoes.";
    if (/necklace|tie|scarf/.test(t))
      return "Frame the neckline with a plain " + neutral + " shirt.";
    if (/bracelet|watch/.test(t))
      return "Turn the cuff back once to leave the wrist visible.";
    return (
      "Pair with a plain " + neutral + " layer so the accessory stands out."
    );
  }
  if (p.category === "Outerwear") {
    if (/varsity|bomber/.test(t))
      return (
        "Keep the jacket open over a plain tee and pick up the " +
        accent +
        " tone in your shoes."
      );
    if (/blazer/.test(t))
      return "Layer over a fine knit and straight " + neutral + " trousers.";
    return (
      "Wear open over a " + neutral + " top with clean, straight-leg trousers."
    );
  }
  if (pattern === "checked" || pattern === "striped" || pattern === "floral")
    return (
      "Pair the " +
      pattern +
      " fabric with plain " +
      neutral +
      " trousers and simple shoes."
    );
  if (/polo/.test(t))
    return (
      "Leave the top button open and pair with " +
      neutral +
      " chinos and loafers."
    );
  if (/kurta/.test(t))
    return (
      "Try slim " +
      neutral +
      " trousers with flat sandals to balance the long cut."
    );
  if (/sweater|hoodie|sweatshirt/.test(t))
    return "Layer over a cotton tee with straight " + neutral + " jeans.";
  if (/button|blouse/.test(t))
    return sleeve === "Long"
      ? "Turn the cuffs back once and tuck the shirt into " +
          neutral +
          " trousers."
      : "Tuck the front into " + neutral + " trousers and add a slim belt.";
  if (/crop/.test(t))
    return "Pair with high-rise " + neutral + " jeans and low sneakers.";
  return (
    "Try " +
    neutral +
    " jeans with low-top sneakers. Keep the front of the tee visible."
  );
}

function suggestions(p) {
  const t = garmentText(p);
  const athletic =
    /jogger|legging|jersey|running|sneaker|tank|hoodie|sweatshirt|graphic tee|slide|flip|capris|shorts|backpack/.test(
      t,
    );
  const formal =
    /blazer|loafer|heels?|trousers|button-down|blouse|trench|coat|lace-up shoes|clutch|necktie|\btie\b/.test(
      t,
    );
  const evening = /gown|tuxedo|evening|stiletto/.test(t);
  const fitted = fitOptions(p);
  const sleeve = fitted.find(([key]) => key === "sleeveFit")?.[2];
  const light =
    sleeve === "Sleeveless" ||
    sleeve === "Short" ||
    /capri|shorts|tank|crop|sandals|slide|flip/.test(t);
  const heavy =
    /coat|sweater|hoodie|puffer|cardigan|sweatshirt|beanie|scarf|jacket|boots/.test(
      t,
    );
  const occasions = evening
    ? ["Date Night"]
    : athletic
      ? ["Casual", "Athleisure"]
      : formal
        ? ["Smart Casual", "Work", "Date Night"]
        : isDress(p) || isSkirt(p)
          ? ["Smart Casual", "Date Night"]
          : ["Casual", "Smart Casual"];
  return {
    ...Object.fromEntries(fitted.map(([k, , v]) => [k, v])),
    name: autoName(p),
    formality: evening ? 4 : athletic ? 1 : formal ? 3 : 2,
    warmth: heavy ? 3 : light ? 1 : 2,
    occasions,
    styleNotes: stylingTip(p),
  };
}

// Preserve legacy items in place. Missing fields are filled in memory. A field
// deliberately cleared in the editor stays cleared on reload or on rescan.
export function fillDetails(item) {
  const legacy = !Array.isArray(item.editedFields);
  const edits = new Set(item.editedFields || []);
  if (legacy) {
    if (item.styleNotes?.trim()) edits.add("styleNotes");
    if (item.name && item.name !== autoName(item)) edits.add("name");
  }
  const p = { ...item, editedFields: [...edits] };
  if (!p.category) p.category = "Top";
  if (!p.subCategory && !edits.has("subCategory"))
    p.subCategory = genericTypes[p.category] || "garment";
  if (!p.colorName) p.colorName = p.fabricRGB ? shade(p.fabricRGB) : "Grey";
  p.pattern ||= "Solid";
  p.secondaryColor ??= "";
  const auto = suggestions(p);
  for (const [key, value] of Object.entries(auto)) {
    if (edits.has(key)) continue;
    if (
      p[key] == null ||
      p[key] === "" ||
      (Array.isArray(p[key]) && !p[key].length)
    )
      p[key] = value;
  }
  return p;
}

export function updatePiece(item, key, value) {
  const edits = new Set(item.editedFields || []);
  const next = { ...item, [key]: value };
  edits.add(key);
  if (key === "category" || key === "subCategory") {
    if (key === "category" && item.category !== value)
      next.subCategory = genericTypes[value];
    for (const k of fitKeys) {
      delete next[k];
      edits.delete(k);
    }
    edits.add("category");
    edits.add("subCategory");
    next.uncertain = false;
  }
  if (key === "fabricRGB") {
    next.colorName = shade(value);
    next.customColor = true;
    edits.add("colorName");
  }
  if (key === "colorName" && item.colorName !== value) {
    next.fabricRGB = undefined;
    next.customColor = true;
    edits.add("fabricRGB");
  }
  if (key !== "name" && item.name !== autoName(item) && !item.editedFields)
    edits.add("name");
  next.editedFields = [...edits];
  // Updating type, print or fit also refreshes any dependent, unedited advice.
  if (
    [
      "category",
      "subCategory",
      "pattern",
      "secondaryColor",
      "colorName",
      "fabricRGB",
      ...fitKeys,
    ].includes(key)
  ) {
    const defaults = suggestions(next);
    for (const [field, v] of Object.entries(defaults)) {
      if (edits.has(field)) continue;
      if (
        ["name", "styleNotes"].includes(field) ||
        ["category", "subCategory", "sleeveFit", "lengthFit"].includes(key)
      )
        next[field] = v;
    }
  }
  return next;
}

export function applyRescan(item, suggestion) {
  const old = fillDetails(item);
  const refreshed = { ...old, customColor: false };
  for (const k of fitKeys) delete refreshed[k];
  Object.assign(refreshed, suggestion);
  refreshed.photo = old.photo;
  refreshed.panel = old.panel || suggestion.panel;
  refreshed.editedFields = old.editedFields;
  const edits = new Set(old.editedFields);
  for (const key of edits) refreshed[key] = old[key];
  if (edits.has("colorName") || edits.has("fabricRGB")) {
    refreshed.customColor = true;
    refreshed.fabricRGB = old.fabricRGB;
  }
  if (edits.has("subCategory")) {
    for (const k of fitKeys) if (!edits.has(k)) delete refreshed[k];
  }
  for (const [k, value] of Object.entries(suggestions(refreshed)))
    if (!edits.has(k)) refreshed[k] = value;
  return refreshed;
}

export function previewOutfit(piece) {
  const pieces = [piece];
  if (piece.category !== "Top")
    pieces.push({
      id: "base-top",
      category: "Top",
      subCategory: "T-shirt",
      colorName: "White",
      pattern: "Solid",
      fabricRGB: [221, 220, 214],
    });
  if (piece.category !== "Bottom" && !isDress(piece))
    pieces.push({
      id: "base-trousers",
      category: "Bottom",
      subCategory: "trousers",
      colorName: "Grey",
      pattern: "Solid",
      fabricRGB: [65, 66, 71],
    });
  return pieces;
}
