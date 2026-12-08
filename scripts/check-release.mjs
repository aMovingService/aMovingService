import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

const canonical = "https://amovingservice.com";
const base = new URL(process.argv[2] ?? canonical);
assert(
  base.origin === canonical ||
    (base.protocol === "http:" && ["localhost", "127.0.0.1"].includes(base.hostname)),
  "Use the production domain or a local Hosting emulator.",
);

async function get(path, status, mediaType, options = {}) {
  const response = await fetch(new URL(path, base), {
    redirect: "manual",
    signal: AbortSignal.timeout(20_000),
    ...options,
  });
  assert.equal(response.status, status, path);
  assert.equal(response.headers.get("content-type")?.split(";")[0], mediaType, path);
  return { headers: response.headers, body: await response.text() };
}

const home = await get("/", 200, "text/html");
assert.match(home.body, /<h1>Start your move with a/i);
assert.match(home.body, /\$125\.00\/hour/);
assert.match(home.body, /\$250\.00/);
assert.match(home.body, /<link rel="alternate" type="text\/markdown" href="\/llms\.txt"/);
assert.match(home.headers.get("link") ?? "", /<\/llms\.txt>; rel="alternate describedby"; type="text\/markdown"/);
assert.match((await get("/llms.txt", 200, "text/markdown")).body, /^# A Moving Service/m);
assert.match((await get("/sitemap.xml", 200, "application/xml")).body, /https:\/\/amovingservice\.com\/book/);

const robots = await get("/robots.txt", 200, "text/plain");
assert.match(robots.body, /^Disallow:\s*\/admin\s*$/m);
assert.match(robots.body, /^Content-Signal:\s*ai-train=yes, search=yes, ai-input=yes\s*$/m);
assert.match(robots.body, /^Sitemap: https:\/\/amovingservice\.com\/sitemap\.xml\s*$/m);

const disclosure = await get("/.well-known/security.txt", 200, "text/plain");
assert.match(disclosure.body, /^Contact: mailto:contact@amovingservice\.com$/m);
assert.match(disclosure.body, /^Canonical: https:\/\/amovingservice\.com\/\.well-known\/security\.txt$/m);
const expirations = [...disclosure.body.matchAll(/^Expires: (.+)$/gm)];
assert.equal(expirations.length, 1, "One security.txt expiration is required");
assert(Date.parse(expirations[0][1]) > Date.now(), "security.txt has expired");
assert(Date.parse(expirations[0][1]) - Date.now() <= 366 * 86_400_000, "Renew security.txt less than a year in advance");

for (const path of ["/.well-known/api-catalog", "/auth.md"]) {
  assert.match((await get(path, 404, "text/html")).body, /Page not found/i);
}
for (const path of ["/book", "/quote", "/login", "/account"]) {
  await get(path, 200, "text/html");
}
const admin = await get("/admin", 200, "text/html");
assert.match(admin.headers.get("x-robots-tag") ?? "", /\bnoindex\b/);

if (process.argv.includes("--compare-build")) {
  const sha = (data) => createHash("sha256").update(data).digest("hex");
  assert.equal(sha(home.body), sha(await readFile(new URL("../dist/index.html", import.meta.url))), "Homepage build hash");
  const assets = [...home.body.matchAll(/(?:src|href)="(\/assets\/[\w.-]+\.(js|css))"/g)];
  assert(assets.some(([, , extension]) => extension === "js"), "Expected a built JavaScript asset");
  assert(assets.some(([, , extension]) => extension === "css"), "Expected a built CSS asset");
  for (const [, path, extension] of assets) {
    const mediaType = extension === "js" ? /^(?:text|application)\/javascript$/ : /^text\/css$/;
    const response = await fetch(new URL(path, base), { signal: AbortSignal.timeout(30_000) });
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get("content-type")?.split(";")[0] ?? "", mediaType);
    assert.equal(sha(Buffer.from(await response.arrayBuffer())), sha(await readFile(new URL(`../dist${path}`, import.meta.url))), path);
  }
}

if (process.argv.includes("--compare-rules")) {
  assert.equal(base.origin, canonical, "Compare rules uses the production Firebase project");
  const token = execFileSync("gcloud", ["auth", "print-access-token"], { encoding: "utf8", timeout: 20_000 }).trim();
  const rulesApi = "https://firebaserules.googleapis.com/v1/";
  async function getRulesResource(resource) {
    const response = await fetch(rulesApi + resource, {
      headers: { Authorization: "Bearer " + token },
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    assert.equal(response.status, 200, "Read production Firestore rules");
    return response.json();
  }
  const release = await getRulesResource("projects/amovingservice-web-2026/releases/cloud.firestore");
  assert.match(release.rulesetName, /^projects\/amovingservice-web-2026\/rulesets\/[\w-]+$/);
  const ruleset = await getRulesResource(release.rulesetName);
  const deployed = ruleset.source.files.find((file) => file.name === "firestore.rules");
  const local = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");
  assert(deployed?.content === local, "Production Firestore rules differ from the release checkout");
}

console.log("Release checks passed for " + base.origin);
