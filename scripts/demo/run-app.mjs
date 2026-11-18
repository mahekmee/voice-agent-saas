#!/usr/bin/env node
/**
 * Starts `next dev` with the settings from .env.demo. (Node's --env-file
 * flag cannot be used here because Next.js starts child processes.)
 *
 * Usage: npm run demo:app
 */
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

process.loadEnvFile(".env.demo");
const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");
const child = spawn(process.execPath, [nextBin, "dev", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: process.env,
});
child.on("exit", (code) => process.exit(code ?? 0));
