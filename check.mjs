import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const url = process.env.APP_URL || "http://127.0.0.1:3000";
const browser = await chromium.launch({ channel: "msedge" });

try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (e) => {
    console.error("PAGEERROR:", e.message);
    errors.push(e.message);
  });

  // Check Next.js API routes first
  const healthRes = await page.request.get(url + "/api/health");
  if (!healthRes.ok()) throw new Error("Health endpoint failed");
  const healthJson = await healthRes.json();
  if (!healthJson.ok) throw new Error("Unexpected health payload");

  await page.goto(url);
  await page.waitForSelector("h1");
  await page.evaluate(() => document.fonts.ready);

  // Confirm AI Settings button is completely removed
  if ((await page.getByText("AI Settings").count()) > 0) {
    throw new Error("AI Settings should be removed");
  }

  async function shots(name) {
    for (const [width, height] of [
      [1440, 900],
      [1280, 720],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(450);
      const dims = await page.evaluate(() => [
        document.body.scrollWidth,
        document.body.scrollHeight,
      ]);
      console.log(name, width, dims);
      const overflow = await page.evaluate(
        () =>
          document.body.scrollWidth > innerWidth ||
          [...document.querySelectorAll(".ant-modal-content")].some(
            (el) => el.getBoundingClientRect().bottom > innerHeight + 1,
          ),
      );
      if (overflow) throw new Error("Overflow at " + name + " " + width);
      await page.screenshot({ path: name + width + ".png" });
    }
  }

  await shots("home");
  await page.getByText("Load Sample Capsule").click();
  await page.waitForSelector(".stage3d canvas");
  await page.waitForTimeout(600);
  await shots("fit");

  // Capture closeups of the 3D mannequin from Front, 3/4, Side, Back and Cool (with Jacket)
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(300);
  await page.locator(".fitting").screenshot({ path: "mannequin_3q.png" });
  await page.locator(".fit-views button", { hasText: "Front" }).click();
  await page.waitForTimeout(250);
  await page.locator(".fitting").screenshot({ path: "mannequin_front.png" });
  await page.locator(".fit-views button", { hasText: "Side" }).click();
  await page.waitForTimeout(250);
  await page.locator(".fitting").screenshot({ path: "mannequin_side.png" });
  await page.locator(".fit-views button", { hasText: "Back" }).click();
  await page.waitForTimeout(250);
  await page.locator(".fitting").screenshot({ path: "mannequin_back.png" });

  // Switch to Cool weather to inspect Outerwear (Varsity jacket / Trench coat) placement
  await page.getByRole("button", { name: "Cool", exact: true }).click();
  await page.waitForTimeout(450);
  await page.locator(".fit-views button", { hasText: "Front" }).click();
  await page.waitForTimeout(250);
  await page.locator(".fitting").screenshot({ path: "mannequin_cool.png" });

  // Also test POST /api/style backend endpoint
  const styleRes = await page.request.post(url + "/api/style", {
    data: { items: [], occasion: "Casual", weather: "Mild" },
  });
  if (!styleRes.ok()) throw new Error("Style API failed");

  const click = (t) => page.getByText(t, { exact: true }).first().click();
  await click("Save Look");
  await click("Lookbook");
  await click("Wear today");
  await page.reload();
  await page.waitForSelector(".books article");
  await click("Wardrobe");
  await page.locator(".item").first().click();
  await shots("modal");
  await click("Build OOTD Around This");

  // Upload real test garment photos if available, or 4 synthetic ones for worker check
  await click("Add Clothes");
  const testBuffer = readFileSync("home1280.png");
  await page.locator("input[type=file]").setInputFiles(
    Array.from({ length: 4 }, (_, i) => ({
      name: "Top" + i + ".png",
      mimeType: "image/png",
      buffer: testBuffer,
    })),
  );
  await page.waitForSelector(".review:visible", { timeout: 30000 });
  console.log("Review rows:", await page.locator(".review:visible").count());
  await click("Add to Wardrobe");
  await page.waitForTimeout(1200);
  await page.reload();
  await page.waitForSelector(".item");
  const totalItems = await page.locator(".item").count();
  if (totalItems !== 16) throw new Error("Expected 16 items, got " + totalItems);
  if (errors.length) throw new Error("Page errors: " + errors.join("; "));
  console.log("ALL CHECKS PASSED");
} finally {
  await browser.close();
}
