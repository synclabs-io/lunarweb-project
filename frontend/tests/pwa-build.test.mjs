import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const dist = new URL("../dist/", import.meta.url);
const manifest = JSON.parse(
  readFileSync(new URL("manifest.webmanifest", dist), "utf8"),
);
const entries = [];
const routes = [];
const handlers = new Map();
const worker = {
  precacheAndRoute: (list) => entries.push(...list),
  cleanupOutdatedCaches() {},
  createHandlerBoundToURL: (url) => url,
  registerRoute: (route) => routes.push(route),
  NavigationRoute: class {
    constructor(handler, options) {
      this.handler = handler;
      this.options = options;
    }
  },
};
const skipWaiting = () => {
  throw new Error("Worker must not activate without user action");
};
const define = (dependencies, factory) => factory(worker);
vm.runInNewContext(readFileSync(new URL("sw.js", dist), "utf8"), {
  self: {
    define,
    skipWaiting,
    addEventListener: (type, handler) => handlers.set(type, handler),
  },
  define,
});

test("manifest supports standalone installation and correctly sized PNG icons", () => {
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.start_url, "/login");
  assert.equal(manifest.scope, "/");
  for (const size of [192, 512]) {
    const icon = manifest.icons.find(
      (icon) => icon.sizes === `${size}x${size}` && icon.purpose === "any",
    );
    assert.ok(icon);
    const png = readFileSync(new URL(icon.src.slice(1), dist));
    assert.equal(png.subarray(1, 4).toString(), "PNG");
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
  assert.ok(manifest.icons.some((icon) => icon.purpose === "maskable"));
  const html = readFileSync(new URL("index.html", dist), "utf8");
  assert.match(html, /rel="manifest"/);
  assert.match(html, /rel="apple-touch-icon"/);
});

test("only application assets enter the precache, never personal API responses", () => {
  assert.ok(entries.some((entry) => entry.url === "index.html"));
  assert.ok(entries.some((entry) => entry.url.endsWith(".woff2")));
  for (const entry of entries) {
    assert.match(
      entry.url,
      /^(?:index\.html|manifest\.webmanifest|(?:assets|fonts|icons)\/[^?]+\.(?:js|css|svg|png|woff2))$/,
    );
    assert.doesNotMatch(entry.url, /(?:^|\/)api\//);
    assert.doesNotMatch(entry.url, /\.pdf$/);
  }
  assert.ok(
    entries.find((entry) => entry.url === "assets/favicon.svg").revision,
  );
});

test("offline navigation fallback excludes APIs and files", () => {
  assert.equal(routes.length, 1);
  assert.equal(routes[0].handler, "/index.html");
  const matches = (path) =>
    routes[0].options.allowlist.some((regex) => regex.test(path));
  for (const path of [
    "/",
    "/login",
    "/documents",
    "/documents/assignment-id",
    "/history",
    "/people",
  ])
    assert.equal(matches(path), true);
  for (const path of [
    "/api/v1/session",
    "/api/v1/assignments/id/file",
    "/integrations/1c/v1/employees/lookup",
    "/documents/id/file",
    "/secret.pdf",
    "/assign",
  ])
    assert.equal(matches(path), false);
  assert.ok(handlers.has("message"));
});
