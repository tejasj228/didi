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

  // Confirm AI Settings and Load Sample Capsule buttons are removed
  if ((await page.getByText("AI Settings").count()) > 0) {
    throw new Error("AI Settings should be removed");
  }
  if ((await page.getByText("Load Sample Capsule").count()) > 0) {
    throw new Error("Load Sample Capsule should be removed");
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
  const hasReal = ["models/4.jpg", "models/1.jpg", "models/10.jpg"].every((f) => {
    try {
      readFileSync(f);
      return true;
    } catch {
      return false;
    }
  });
  if (hasReal) {
    await page.locator("input[type=file]").setInputFiles([
      "models/4.jpg",
      "models/1.jpg",
      "models/10.jpg",
    ]);
  } else {
    const testBuffer = readFileSync("home1280.png");
    await page.locator("input[type=file]").setInputFiles([
      { name: "Top1.png", mimeType: "image/png", buffer: testBuffer },
      { name: "Bottom1.png", mimeType: "image/png", buffer: testBuffer },
      { name: "Shoes1.png", mimeType: "image/png", buffer: testBuffer },
    ]);
  }
  await page.waitForSelector(".review:visible", { timeout: 30000 });
  const click = (t) => page.getByText(t, { exact: true }).first().click();
  await click("Add to Wardrobe");
  await page.waitForSelector(".item");
  await click("OOTD");
  await page.waitForSelector(".stage3d canvas");
  await page.waitForTimeout(500);
  await shots("fit");
  await page.setViewportSize({ width: 1440, height: 900 });
  const styleRes = await page.request.post(url + "/api/style", {
    data: { items: [], occasion: "Casual", weather: "Mild" },
  });
  if (!styleRes.ok()) throw new Error("Style API failed");
  await click("Wardrobe");
  await page.locator(".item").first().click();
  await shots("modal");
  await page.reload();
  await page.waitForSelector(".item");
  const totalItems = await page.locator(".item").count();
  if (totalItems !== 3) throw new Error("Expected 3 items, got " + totalItems);
  if (errors.length) throw new Error("Page errors: " + errors.join("; "));
  console.log("ALL CHECKS PASSED");
} finally {
  await browser.close();
}
