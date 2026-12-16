import test from "node:test";
import assert from "node:assert/strict";
import { allowed, dominant, outfits, sample } from "./lib/engine.js";

test("histogram keeps the majority color", () =>
  assert.equal(
    dominant([255, 255, 255, 255, 0, 0, 0, 255, 0, 0, 0, 255]),
    "Black",
  ));

test("anchor, weather and formality constraints", () => {
  const items = sample();
  for (const w of ["Warm", "Cool", "Mild"]) {
    for (const p of items) {
      const { best, count } = outfits(items, "Work", w, p.id);
      assert.equal(count > 0, best.length > 0);
      for (const v of best) {
        assert(v.pieceIds.includes(p.id));
        const ps = items.filter((q) => v.pieceIds.includes(q.id));
        assert(
          ps.every(
            (q) =>
              allowed(q, w) &&
              ps.every((x) => Math.abs(x.formality - q.formality) <= 1),
          ),
        );
      }
    }
  }
});
