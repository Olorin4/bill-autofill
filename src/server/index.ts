import { resolve } from "node:path";
import express from "express";
import { createClaudeExtractor } from "../extract/claude";
import { createApp } from "./app";
import { readConfig } from "./config";

try {
  process.loadEnvFile(); // .env, if present
} catch {
  // no .env file: rely on the real environment
}

let config;
try {
  config = readConfig(process.env);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
const { model, fallbackModel, effort, host, port } = config;

const app = createApp({
  extract: createClaudeExtractor({ model, effort }),
  fallback: fallbackModel ? createClaudeExtractor({ model: fallbackModel, effort }) : undefined,
  effort,
  // Local-only server: accept only local Host names (blocks DNS rebinding).
  allowedHosts: ["127.0.0.1", "localhost", "::1"].includes(host) ? ["localhost", "127.0.0.1", "[::1]"] : undefined,
});

if (process.env.NODE_ENV === "production") {
  const webRoot = resolve("dist/web");
  app.use(express.static(webRoot));
  app.get("/{*page}", (_req, res) => res.sendFile(resolve(webRoot, "index.html")));
}

app.listen(port, host, (err) => {
  if (err) {
    console.error(err.message);
    process.exit(1);
  }
  console.log(
    `Bill Autofill on http://${host}:${port} (model ${model}${fallbackModel ? ` → ${fallbackModel} on failed checks` : ""}, effort ${effort})`,
  );
});
