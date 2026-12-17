import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shade, swatches } from "./lib/shades.js";
import { detectLayout, N, splitFlat } from "./workers/regions.js";
import {
  legLengths,
  lengthOf,
  sleeveOf,
  carryOf,
  hemHeight,
  colorHex,
} from "./lib/garment.js";
import {
  previewOutfit,
  updatePiece,
  fillDetails,
  applyRescan,
} from "./lib/editor.js";
import { palette, outfits } from "./lib/engine.js";

test("capri variants and explicit hem settings drive actual world heights", () => {
  const pants = { category: "Bottom", subCategory: "pants" };
  for (const name of [
    "Black capri pants",
    "Kepri",
    "Kapris",
    "3/4 leggings",
    "¾ pants",
    "Cropped jeans",
    "Mid-calf trousers",
  ]) {
    assert.equal(lengthOf({ ...pants, name }), "Capri", name);
  }
  const heights = legLengths.map((lengthFit) =>
    hemHeight({ ...pants, lengthFit }),
  );
  assert.deepEqual(heights, [0.594, 0.475, 0.321, 0.167, 0.102]);
  assert.equal(
    hemHeight({ ...pants, subCategory: "capris", lengthFit: "Knee" }),
    0.475,
  );
  assert.equal(hemHeight({ ...pants, subCategory: "capris" }, true), 0.321);
  assert.equal(hemHeight(pants, true), 0.202);
});

test("correcting type or carry clears stale fits without changing a custom name", () => {
  const pants = {
    category: "Bottom",
    subCategory: "jeans",
    name: "Blue jeans",
    colorName: "Blue",
    lengthFit: "Full",
  };
  const cropped = updatePiece(pants, "subCategory", "capris");
  assert.equal(cropped.name, "Blue capris");
  assert.equal(lengthOf(cropped), "Capri");
  assert.equal(
    sleeveOf({ subCategory: "button-down shirt", sleeveFit: "Short" }),
    "Short",
  );
  assert.equal(carryOf({ subCategory: "side bag" }), "Crossbody");
  const bag = updatePiece(
    { subCategory: "tote bag", carryFit: "Hand", name: "Weekend" },
    "subCategory",
    "backpack",
  );
  assert.equal(carryOf(bag), "Back");
  assert.equal(bag.name, "Weekend");
  assert.equal(carryOf({ ...bag, carryFit: "Shoulder" }), "Shoulder");
});

test("RGB clustering ignores the background and retains both yarn colors", () => {
  const groups = swatches(
    new Uint8ClampedArray([
      235, 236, 232, 255, 35, 43, 78, 255, 38, 47, 80, 255, 230, 181, 41, 255,
      241, 245, 243, 255,
    ]),
    [0, 1, 1, 1, 0],
  );
  assert.equal(groups.length, 2);
  assert.equal(groups[0].name, "Navy");
  assert.equal(groups[1].name, "Gold");
  for (const [rgb, name] of [
    [[117, 121, 105], "Olive"],
    [[225, 199, 81], "Yellow"],
    [[179, 215, 226], "Sky blue"],
    [[233, 209, 186], "Cream"],
    [[45, 44, 43], "Black"],
    [[129, 91, 54], "Brown"],
  ]) {
    assert.equal(shade(rgb), name);
  }
  const item = updatePiece(
    { colorName: "Grey", detectedColor: "Grey" },
    "fabricRGB",
    [117, 121, 105],
  );
  assert.equal(colorHex(item, palette), "#757969");
  assert.equal(
    colorHex(updatePiece(item, "colorName", "Blue"), palette),
    palette.Blue.hex,
  );
});

test("off-center person separates capris, top, shoes and bag using actual mask extent", () => {
  const ids = new Uint8Array(N * N);
  const block = (label, x, y, w, h) => {
    for (let j = 0; j < h; j++)
      ids.fill(label, N * (j + y) + x, N * (j + y) + x + w);
  };
  block(11, 20, 3, 13, 14);
  block(4, 13, 17, 30, 33);
  block(14, 6, 30, 7, 24);
  block(6, 13, 50, 28, 45);
  block(12, 14, 95, 10, 20);
  block(13, 30, 95, 10, 20);
  block(9, 13, 115, 12, 7);
  block(10, 30, 115, 12, 7);
  block(16, 44, 38, 16, 27);
  const { list, human, full } = detectLayout(ids);
  assert.ok(human && full);
  assert.deepEqual(
    list.map((x) => x.kind),
    ["upper", "pants", "shoes", "bag"],
  );
  assert.equal(list[1].lengthFit, "Capri");
  assert.equal(list[0].sleeveFit, "Short");
  assert.equal(list[2].pixels, 168);
});

test("flat lay keeps disconnected articles even if they have the same color", () => {
  const pixels = new Uint8ClampedArray(N * N * 4).fill(255);
  for (let y = 13; y < 85; y++)
    for (const x of [14, 77])
      pixels.fill(21, (y * N + x) * 4, (y * N + x + 25) * 4);
  const result = splitFlat(pixels);
  assert.equal(result.length, 2);
  assert.ok(result[0].mask.every((value, i) => !value || !result[1].mask[i]));
});

test("dresses work alone and do not hide an anchored bottom", () => {
  const dress = {
    id: "d",
    category: "Top",
    subCategory: "dress",
    colorName: "Pink",
    name: "Dress",
    formality: 2,
    warmth: 2,
  };
  const bottom = {
    ...dress,
    id: "b",
    category: "Bottom",
    subCategory: "jeans",
  };
  const shirt = { ...dress, id: "s", subCategory: "T-shirt" };
  const d = outfits([dress], "Casual", "Mild", "");
  assert.equal(d.count, 1);
  assert.ok(Number.isFinite(d.best[0].score));
  assert.deepEqual(d.best[0].pieceIds, ["d"]);
  const mix = outfits([dress, bottom, shirt], "Casual", "Mild", "b");
  assert.equal(mix.count, 1);
  assert.deepEqual(mix.best[0].pieceIds, ["s", "b"]);
  assert.deepEqual(previewOutfit(dress), [dress]);
  assert.deepEqual(
    previewOutfit(bottom).map((x) => x.category),
    ["Bottom", "Top"],
  );
});

test("body asset, segmentation weights, catalog and classifier are consistent", () => {
  const buf = readFileSync("public/assets/form-v1.bin");
  const n = buf.readUInt32LE(0),
    t = buf.readUInt32LE(4);
  assert.ok(n > 12000 && t > 25000);
  assert.equal(buf.length, 8 + 6 * n + 7 * t);
  for (let i = 0; i < 3 * t; i++)
    assert.ok(buf.readUInt16LE(8 + n * 6 + 2 * i) < n);
  for (const path of ["parse-b0-v1.onnx", "salient-v1.onnx"])
    assert.ok(readFileSync("public/assets/" + path).length > 4000000);
  const json = (path) => JSON.parse(readFileSync(path, "utf8"));
  const options = Object.values(json("lib/catalog.json")).flat();
  const labels = json("labels.json");
  assert.deepEqual(
    options,
    labels.garments.map((x) => x[1]),
  );
  for (const [label, bias, w] of json("workers/products.json")) {
    assert.ok(options.includes(label));
    assert.equal(w.length, labels.garments[0][2].length);
    assert.ok(Number.isFinite(bias) && w.every(Number.isFinite));
  }
});

test("import, old records and rescans suggest editable occasion, fit, warmth and advice", () => {
  const polo = fillDetails({
    category: "Top",
    subCategory: "polo shirt",
    colorName: "Blue",
    photo: "small",
    panel: "hi-res",
  });
  assert.equal(polo.name, "Blue polo shirt");
  assert.equal(polo.pattern, "Solid");
  assert.equal(polo.secondaryColor, "");
  assert.equal(polo.sleeveFit, "Short");
  assert.equal(polo.warmth, 1);
  assert.equal(polo.formality, 2);
  assert.ok(polo.occasions.includes("Smart Casual"));
  assert.match(polo.styleNotes, /button/);
  const old = fillDetails({ ...polo, styleNotes: "", editedFields: undefined });
  assert.ok(old.styleNotes);
  const long = updatePiece(polo, "sleeveFit", "Long");
  assert.equal(long.warmth, 2);
  const adjusted = Object.entries({
    subCategory: "button-down shirt",
    name: "Friday shirt",
    sleeveFit: "Elbow",
    secondaryColor: "White",
    warmth: 3,
    formality: 4,
    styleNotes: "Keep the collar open.",
    occasions: ["Work"],
    fabricRGB: [87, 82, 83],
  }).reduce((p, [k, v]) => updatePiece(p, k, v), long);
  const suggestion = fillDetails({
    category: "Bottom",
    subCategory: "capris",
    colorName: "Pink",
    photo: "crop",
    panel: "low-res",
  });
  const stored = fillDetails(
    JSON.parse(JSON.stringify(applyRescan(adjusted, suggestion))),
  );
  for (const field of [
    "name",
    "category",
    "subCategory",
    "sleeveFit",
    "secondaryColor",
    "formality",
    "warmth",
    "styleNotes",
    "occasions",
    "fabricRGB",
    "photo",
    "panel",
  ]) {
    assert.deepEqual(stored[field], adjusted[field], field);
  }
  assert.equal(stored.lengthFit, undefined);
  assert.equal(fillDetails(updatePiece(polo, "styleNotes", "")).styleNotes, "");
  assert.deepEqual(
    fillDetails(updatePiece(polo, "occasions", [])).occasions,
    [],
  );
});
