import { expect, test } from "vitest";
import viteConfig from "../vite.config";

// Vite matches a string proxy key as a URL prefix.
const proxyKeys = () => {
  const config = typeof viteConfig === "function" ? viteConfig({ mode: "test", command: "serve" }) : viteConfig;
  return Object.keys((config as { server?: { proxy?: Record<string, unknown> } }).server?.proxy ?? {});
};
const proxied = (url: string) => proxyKeys().some((key) => url.startsWith(key));

test("the dev proxy sends API calls to the server", () => {
  expect(proxied("/api/extract")).toBe(true);
  expect(proxied("/api/submit")).toBe(true);
});

test("the dev proxy leaves the page's own modules to Vite (src/web/api.ts is served as /api.ts)", () => {
  expect(proxied("/api.ts")).toBe(false);
});
