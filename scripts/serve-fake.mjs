#!/usr/bin/env node
/**
 * Static server for buttonmash. /data/family.json and /data/family.js are
 * the fictional fixture, never the real tree in data/family.json.
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixturePath = path.join(root, "tests", "fixtures", "fake-family.json");
const fakeNotablesPath = path.join(root, "tests", "fixtures", "fake-notables.json");
const realFamilyPath = path.join(root, "data", "family.json");

const MIME = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
};

export function fixtureDocument() {
  const text = fs.readFileSync(fixturePath, "utf8");
  const doc = JSON.parse(text);
  if (doc.synthetic !== true || doc.title !== "Fictional crawl family") {
    throw new Error("Refusing to serve a fixture that is not the fictional crawl family.");
  }
  if (JSON.stringify(doc).includes("fe-START") || JSON.stringify(doc).includes("fe-MAEX6")) {
    throw new Error("Refusing to serve a fixture that contains real family ids.");
  }
  return doc;
}

export function isRealFamilyFile(filePath) {
  return path.resolve(filePath) === realFamilyPath;
}

/** Pathname the browser asked for, or null when it must be refused. */
export function safePathname(urlPath) {
  let pathname = decodeURIComponent(String(urlPath || "/").split("?")[0]);
  if (pathname === "/") pathname = "/index.html";
  pathname = path.posix.normalize(pathname);
  if (!pathname.startsWith("/")) pathname = `/${pathname}`;
  if (pathname.includes("\0")) return null;
  return pathname;
}

function fileFor(pathname) {
  const relative = pathname.replace(/^\/+/, "");
  const file = path.resolve(root, relative);
  if (file !== root && !file.startsWith(`${root}${path.sep}`)) return null;
  return file;
}

function send(res, status, body, type) {
  res.writeHead(status, {
    "content-type": type,
    "cache-control": "no-store",
    "x-family-source": "fake",
  });
  res.end(body);
}

export function createFakeServer() {
  const doc = fixtureDocument();
  const json = `${JSON.stringify(doc, null, 2)}\n`;
  const moduleText = `// Synthetic crawl fixture. Not the real family.\nexport const family = ${JSON.stringify(doc, null, 2)};\n`;
  const notables = JSON.parse(fs.readFileSync(fakeNotablesPath, "utf8"));
  if (JSON.stringify(notables).includes("fe-MAEX6") || JSON.stringify(notables).includes("Higman")) {
    throw new Error("Refusing to serve notable bios that are not the fictional fixture.");
  }
  const notablesJson = `${JSON.stringify(notables, null, 2)}\n`;
  const notablesModule = `// Synthetic crawl fixture.\nexport const notables = ${JSON.stringify(notables, null, 2)};\n`;

  return http.createServer((req, res) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      send(res, 405, "Method not allowed\n", "text/plain; charset=utf-8");
      return;
    }
    const pathname = safePathname(new URL(req.url || "/", "http://127.0.0.1").pathname);
    if (!pathname) {
      send(res, 400, "Bad path\n", "text/plain; charset=utf-8");
      return;
    }
    if (pathname === "/data/family.json") {
      send(res, 200, req.method === "HEAD" ? "" : json, MIME[".json"]);
      return;
    }
    if (pathname === "/data/family.js") {
      send(res, 200, req.method === "HEAD" ? "" : moduleText, MIME[".js"]);
      return;
    }
    if (pathname === "/data/notables.json") {
      send(res, 200, req.method === "HEAD" ? "" : notablesJson, MIME[".json"]);
      return;
    }
    if (pathname === "/data/notables.js") {
      send(res, 200, req.method === "HEAD" ? "" : notablesModule, MIME[".js"]);
      return;
    }
    const file = fileFor(pathname);
    if (!file || isRealFamilyFile(file)) {
      send(res, 404, "Not found\n", "text/plain; charset=utf-8");
      return;
    }
    fs.stat(file, (error, stat) => {
      if (error || !stat.isFile()) {
        send(res, 404, "Not found\n", "text/plain; charset=utf-8");
        return;
      }
      const type = MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
      res.writeHead(200, {
        "content-type": type,
        "cache-control": "no-store",
        "x-family-source": "fake",
      });
      if (req.method === "HEAD") {
        res.end();
        return;
      }
      fs.createReadStream(file).pipe(res);
    });
  });
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const port = Number(process.env.PORT || 4173);
  const server = createFakeServer();
  server.listen(port, "127.0.0.1", () => {
    const address = server.address();
    console.log(`fake-family server http://127.0.0.1:${address.port}`);
  });
}
