import express from "express";
import http from "node:http";
import { WebSocketServer } from "ws";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

const PORT = Number(process.env.PORT || 5174);
const HOST = process.env.HOST || "0.0.0.0";

const app = express();
app.use(express.json({ limit: "5mb" }));

const DATA_DIR = path.resolve(process.cwd(), ".data");
const DB_PATH = path.join(DATA_DIR, "graph-db.json");

/** @type {any} */
const DEFAULT_DB = {
  schema_version: 3,
  tables: { graphs: [], nodes: [], edges: [] },
  meta: { current_graph_id: null },
};

async function ensureDataDir() {
  await mkdir(DATA_DIR, { recursive: true });
}

async function loadDb() {
  await ensureDataDir();
  try {
    const raw = await readFile(DB_PATH, "utf8");
    return JSON.parse(raw);
  } catch {
    return DEFAULT_DB;
  }
}

async function saveDb(db) {
  await ensureDataDir();
  const tmp = DB_PATH + ".tmp";
  await writeFile(tmp, JSON.stringify(db, null, 2), "utf8");
  await rename(tmp, DB_PATH);
}

/** @type {import("ws").WebSocket[]} */
const sockets = [];
function broadcast(msg) {
  const s = typeof msg === "string" ? msg : JSON.stringify(msg);
  for (const ws of sockets) {
    if (ws.readyState === ws.OPEN) ws.send(s);
  }
}

app.get("/api/db", async (_req, res) => {
  const db = await loadDb();
  res.json(db);
});

app.put("/api/db", async (req, res) => {
  const db = req.body;
  // minimal validation: must look like our db shape
  if (!db || typeof db !== "object" || !db.tables || !db.meta) {
    res.status(400).json({ ok: false, error: "invalid db payload" });
    return;
  }
  await saveDb(db);
  broadcast({ type: "db-updated", ts: Date.now() });
  res.json({ ok: true });
});

// static
app.use(express.static(process.cwd(), { etag: false, maxAge: 0 }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

wss.on("connection", (ws) => {
  sockets.push(ws);
  ws.send(JSON.stringify({ type: "hello", ts: Date.now() }));
  ws.on("close", () => {
    const i = sockets.indexOf(ws);
    if (i >= 0) sockets.splice(i, 1);
  });
});

server.listen(PORT, HOST, () => {
  // eslint-disable-next-line no-console
  console.log(`[ObsidianPlus] server listening on http://${HOST}:${PORT}`);
});

