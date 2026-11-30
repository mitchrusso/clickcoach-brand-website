import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const flaggedScripts = [
  "js/google-analytics.js",
  "js/screenshot-lightbox.js",
  "js/exit-intent-popup.js",
];
const publicScripts = [
  "marketing-loader",
  "google-analytics",
  "screenshot-lightbox",
  "exit-intent-popup",
  "chatbase-embed",
];

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name === ".git" || entry.name === "node_modules") continue;
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(fullPath));
    else files.push(fullPath);
  }
  return files;
}

const vercel = JSON.parse(await readFile(path.join(root, "vercel.json"), "utf8"));
const globalHeaders = vercel.headers.find((rule) => rule.source === "/(.*)")?.headers || [];
assert.equal(globalHeaders.some((header) => header.key === "Access-Control-Allow-Origin"), false, "Static pages should not advertise a global CORS policy");
const csp = globalHeaders.find((header) => header.key === "Content-Security-Policy")?.value || "";
assert.match(csp, /default-src 'self'/, "The enforced CSP must define a same-origin default");
assert.match(csp, /script-src-attr 'none'/, "The CSP must block inline script attributes");
assert.match(csp, /frame-src https:\/\/clickcoach\.groovesell\.com/, "The CSP must constrain checkout frames to approved providers");
assert.match(csp, /https:\/\/v1\.gdapis\.com/, "The CSP must retain the GrooveSell checkout API origin");
assert.match(csp, /https:\/\/cdnjs\.cloudflare\.com/, "The CSP must retain the exact checkout stylesheet origin");
assert.doesNotMatch(csp, /'unsafe-eval'/, "The production CSP must not allow unsafe-eval");
assert.doesNotMatch(csp, /frame-src https:;/, "The CSP must not allow every HTTPS frame origin");
assert.equal(globalHeaders.some((header) => header.key === "Content-Security-Policy-Report-Only"), false, "The complete policy should be enforced, not report-only");

const contactApi = await readFile(path.join(root, "api/contact.js"), "utf8");
assert.match(contactApi, /isAllowedOrigin\(req\)/, "The contact API must validate request origin");
assert.match(contactApi, /application\/x-www-form-urlencoded/, "The contact API must require the expected form content type");
assert.doesNotMatch(contactApi, /Access-Control-Allow-Origin[^\n]*\*/i, "The contact API must not enable wildcard CORS");

const scriptHeaders = vercel.headers.find((rule) => rule.source === "/js/:path*")?.headers || [];
const scriptCache = scriptHeaders.find((header) => header.key === "Cache-Control")?.value || "";
assert.doesNotMatch(scriptCache, /immutable|max-age=31536000/i, "Queryless scripts must not use a year-long immutable cache");

for (const relativePath of flaggedScripts) {
  const source = await readFile(path.join(root, relativePath), "utf8");
  assert.doesNotMatch(source, /\.innerHTML\s*=/, `${relativePath} must not assign innerHTML`);
}

const files = await walk(root);
const htmlFiles = files.filter((file) => file.endsWith(".html"));
const scriptPattern = new RegExp(`/js/(?:${publicScripts.join("|")})\\.js\\?v=`, "i");
for (const file of htmlFiles) {
  const html = await readFile(file, "utf8");
  assert.doesNotMatch(html, scriptPattern, `${path.relative(root, file)} uses ambiguous query-string script versioning`);
}

const sourceMaps = files.filter((file) => file.endsWith(".map"));
assert.deepEqual(sourceMaps, [], `Public source maps found: ${sourceMaps.map((file) => path.relative(root, file)).join(", ")}`);

console.log(`Security hardening checks passed across ${htmlFiles.length} HTML files.`);
