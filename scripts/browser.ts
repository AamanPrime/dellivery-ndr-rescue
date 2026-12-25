import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { validDays } from "../shared/types.ts";
const browser = await chromium.launch({ executablePath: process.env.CHROME_BIN ?? "/usr/bin/google-chrome" });
try {
  const p = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(10000);
  await p.goto(process.env.APP_URL ?? "http://127.0.0.1:3000");
  await p.waitForSelector("tbody tr");
  await p.evaluate(() => document.fonts.ready);
  async function shot(name: string) {
    if (process.env.SCREENSHOTS) await p.screenshot({ path: `${process.env.SCREENSHOTS}/${name}.png` });
  }
  await shot("overview");
  for (const width of [375, 430, 768, 1024, 1280]) {
    await p.setViewportSize({ width, height: 850 });
    assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth), `Horizontal overflow at ${width}`);
    if (width === 375) await shot("mobile");
  }
  await p.locator("tbody tr").first().click();
  await p.getByText("Take over", { exact: true }).click();
  await p.locator(".thread input").fill("Hi, I can help.");
  await p.locator(".thread input").press("Enter");
  await p.getByText("Hi, I can help.", { exact: true }).waitFor();
  await p.getByText("Customer view").click();
  await p.locator(".phone input").fill("Can you deliver tomorrow?");
  await p.locator(".phone input").press("Enter");
  await p.locator(".phone").getByText("Can you deliver tomorrow?").waitFor();
  await p.keyboard.press("Escape");
  await p.getByText("Resume AI").click();
  await p.getByRole("button", { name: "Take over" }).waitFor();
  await p.keyboard.press("Escape");
  await p.getByText("New conversation").click();
  await p.getByText("Local simulation").click();
  await p.getByText("Start conversation").click();
  await p.locator(".phone input").fill(validDays(Date.now())[1] + " morning");
  await p.locator(".phone input").press("Enter");
  await p.getByText("Yes, confirm").waitFor();
  await shot("customer");
  await p.getByText("Yes, confirm").click();
  await p.getByText("This chat is closed").waitFor();
  await p.keyboard.press("Escape");
  await p.locator(".thread .tabs").getByText("Timeline").click();
  await p.getByText("Simulated TMS: Re-attempt scheduled").waitFor();
  await shot("timeline");
  await p.keyboard.press("Escape");
  await p.getByRole("button", { name: "Filters", exact: true }).click();
  await p.locator("dialog select").nth(2).selectOption("ta");
  await p.getByText("Apply filters").click();
  await p.waitForFunction(() =>
    Array.from(document.querySelectorAll("tbody tr")).every((r) => r.textContent?.includes("Tamil")),
  );
  await p.getByText("Analytics", { exact: true }).click();
  await p.getByText("Cost per rescue").waitFor();
  await shot("analytics");
  await p.getByRole("link", { name: "Conversations" }).click();
  await p.waitForSelector(".inbox .thread");
  await shot("inbox");
  await p.getByText("Brand rules", { exact: true }).click();
  await p.locator(".rule").first().click();
  await p.locator("dialog select").selectOption("Formal");
  await p.getByText("Save changes").click();
  await p.locator(".rule").first().getByText("Formal").waitFor();
  assert.deepEqual(errors, []);
  console.log("Browser checks passed");
} finally {
  await browser.close();
}
