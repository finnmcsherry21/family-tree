#!/usr/bin/env node
/**
 * Start the fake-data server, run buttonmash against it, then stop the server.
 * Never points the crawler at GitHub Pages or the real family file.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const port = String(process.env.PORT || 4173);
const seed = "kindred-fake-1";
const target = `http://127.0.0.1:${port}/`;

function spawnNode(script, extraEnv = {}) {
  return spawn(process.execPath, [script], {
    cwd: root,
    env: { ...process.env, ...extraEnv },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

async function waitForFakeTree(child) {
  let log = "";
  child.stdout.on("data", (chunk) => {
    log += chunk;
    process.stdout.write(chunk);
  });
  child.stderr.on("data", (chunk) => {
    log += chunk;
    process.stderr.write(chunk);
  });
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Fake server exited before it was ready.\n${log}`);
    }
    try {
      const response = await fetch(`${target}data/family.json`, { cache: "no-store" });
      if (response.ok && response.headers.get("x-family-source") === "fake") {
        const doc = await response.json();
        if (doc.synthetic === true && doc.title === "Fictional crawl family" && !doc.people.some((person) => String(person.id).startsWith("fe-"))) {
          return;
        }
        throw new Error("Server answered /data/family.json with something other than the fictional fixture.");
      }
    } catch (error) {
      if (error.message?.includes("fictional fixture")) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Timed out waiting for ${target}`);
}

const server = spawnNode("scripts/serve-fake.mjs", { PORT: port });
let crawl;
let stopping = false;

function stopServer() {
  if (stopping) return;
  stopping = true;
  if (server.exitCode === null) server.kill("SIGTERM");
}

process.on("SIGINT", () => {
  if (crawl && crawl.exitCode === null) crawl.kill("SIGINT");
  stopServer();
});
process.on("SIGTERM", () => {
  if (crawl && crawl.exitCode === null) crawl.kill("SIGTERM");
  stopServer();
});

try {
  await waitForFakeTree(server);
  const bin = path.join(root, "node_modules", ".bin", "buttonmash");
  crawl = spawn(bin, [
    "run",
    target,
    "--seed",
    seed,
    "--config",
    "buttonmash.config.json",
  ], {
    cwd: root,
    stdio: "inherit",
  });
  const [code] = await once(crawl, "exit");
  stopServer();
  await once(server, "exit").catch(() => {});
  process.exit(code ?? 1);
} catch (error) {
  console.error(error.message || error);
  if (crawl && crawl.exitCode === null) crawl.kill("SIGTERM");
  stopServer();
  process.exit(1);
}
