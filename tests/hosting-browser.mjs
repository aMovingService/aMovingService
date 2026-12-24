import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = new URL(process.argv[2] ?? "http://127.0.0.1:5505");
assert(base.protocol === "http:" && ["127.0.0.1", "localhost"].includes(base.hostname));

const browser = await chromium.launch({ channel: process.env.AMS_TEST_CHROME_CHANNEL });
try {
  const staticPage = await browser.newPage({ javaScriptEnabled: false });
  await staticPage.goto(base.href);
  assert.match(await staticPage.locator("main").innerText(), /\$125\.00\/hour/);
  assert.equal(await staticPage.getByRole("link", { name: "Book moving help", exact: true }).count() > 0, true);

  const page = await browser.newPage();
  // The emulator smoke test checks UI only. Block all off-origin requests.
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort(),
  );
  await page.goto(base.href);
  await page.getByRole("main").getByRole("link", { name: "Book moving help", exact: true }).first().click();
  await page.waitForURL(new URL("/book", base).href);
  await page.getByRole("heading", { name: "Reserve your moving help." }).waitFor();
  await page.getByRole("button", { name: /Continue to .*payment/ }).waitFor();
  await page.goto(new URL("/admin", base).href);
  await page.getByText("Employees and administrators sign in from the shared account page.").waitFor();
  assert.equal(await page.getByRole("button", { name: "View quote" }).count(), 0);
  console.log("No-JavaScript homepage, booking navigation, and signed-out staff portal passed.");
} finally {
  await browser.close();
}
