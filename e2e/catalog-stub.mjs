// A local stand-in for the SpoolmanDB catalogue address, for the end-to-end journeys: no journey ever reaches the real internet.
// It listens on the loopback only and serves the real sample of the catalogue (tests/fixtures) as application/json.
//
// What the journeys drive through its control routes (all on the same loopback port):
//   POST /__mode/ok        the sample, as the real catalogue answers it (the default)
//   POST /__mode/down      503 for every request, as a catalogue that is not reachable
//   POST /__mode/garbage   200 application/json with a body that is not a catalogue
//   GET  /__stats          { requests } the number of requests the catalogue address received since the start
//   GET  /__health         200, for the runner to know the stub is up
// The catalogue address itself is /filaments.json.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const port = Number(process.env.E2E_STUB_PORT);
if (!Number.isInteger(port) || port < 1) throw new Error("E2E_STUB_PORT is not set");

const here = path.dirname(fileURLToPath(import.meta.url));
const sample = fs.readFileSync(path.join(here, "..", "tests", "fixtures", "spoolmandb-filaments.sample.json"));

const MODES = new Set(["ok", "down", "garbage"]);
let mode = "ok";
let requests = 0;

function send(res, status, body, type = "application/json") {
  res.writeHead(status, { "content-type": type, "content-length": Buffer.byteLength(body), "cache-control": "no-store" });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const m = /^\/__mode\/([a-z]+)$/.exec(url.pathname);

  if (url.pathname === "/__health") return send(res, 200, "ok", "text/plain");
  if (url.pathname === "/__stats") return send(res, 200, JSON.stringify({ requests }));
  if (m) {
    if (req.method !== "POST" || !MODES.has(m[1])) return send(res, 400, "bad mode", "text/plain");
    mode = m[1];
    return send(res, 200, JSON.stringify({ mode }));
  }

  if (url.pathname !== "/filaments.json") return send(res, 404, "not found", "text/plain");
  requests++;
  if (mode === "down") return send(res, 503, "unavailable", "text/plain");
  if (mode === "garbage") return send(res, 200, JSON.stringify({ this: "is not a catalogue" }));
  res.writeHead(200, { "content-type": "application/json", "content-length": sample.byteLength, "cache-control": "no-store" });
  res.end(sample);
});

server.listen(port, "127.0.0.1");
// a run that ends takes the stub with it
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => server.close(() => process.exit(0)));
