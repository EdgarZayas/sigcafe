import Fastify from "fastify";
import staticFiles from "@fastify/static";
import { connect, SyncConflict, type Packet } from "./storage.js";
import { resolve } from "node:path";
import { existsSync } from "node:fs";
import { createHash, timingSafeEqual } from "node:crypto";
import { loadEnvFile } from "node:process";

const envFile = new URL("../../.env", import.meta.url);
if (existsSync(envFile)) loadEnvFile(envFile);

type Credential = {
  token: string;
  role: "Caja" | "Cajero" | "Encargado" | "Administrador";
  box?: string;
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function validPayload(payload: unknown): boolean {
  if (typeof payload !== "string" || Buffer.byteLength(payload) > 8 * 1024 * 1024) return false;
  try {
    JSON.parse(payload);
    return true;
  } catch {
    return false;
  }
}

const accounts: Credential[] = JSON.parse(
  process.env.SIGCAFE_CREDENTIALS || "[]",
);
if (
  !Array.isArray(accounts) ||
  accounts.some(
    (a) => !a.token || a.token.length < 32 || (a.role === "Caja" && !a.box),
  )
)
  throw Error("Configuración de credenciales inválida");
const digest = (v: string) => createHash("sha256").update(v).digest();
const identity = (header?: string) =>
  header?.startsWith("Bearer ")
    ? accounts.find((a) =>
        timingSafeEqual(digest(a.token), digest(header.slice(7))),
      )
    : undefined;
const db = process.env.MONGODB_URI
  ? await connect(process.env.MONGODB_URI, process.env.MONGODB_DB || "sigcafe")
  : null;
const server = Fastify({
  logger: { redact: ["req.headers.authorization"] },
  bodyLimit: 32 * 1024 * 1024,
});
server.addHook("onClose", async () => { await db?.close(); });
server.get("/health", async () => ({
  status: "ok",
  storage: db ? "mongodb" : "sin configurar",
}));
server.post<{ Body: { box: string; version: number } }>(
  "/api/heartbeat",
  async (req, res) => {
    const auth = identity(req.headers.authorization),
      p = req.body;
    if (auth?.role !== "Caja" || auth.box !== p?.box)
      return res.code(403).send({ error: "Acceso denegado" });
    if (!db) return res.code(503).send({ error: "MongoDB sin configurar" });
    if (!(await db.heartbeat(p.box, p.version)))
      return res.code(409).send({ error: "Versión central incompatible" });
    return { box: p.box, version: p.version, accepted: 0 };
  },
);
server.post<{ Body: Packet }>("/api/sync", async (req, res) => {
  const auth = identity(req.headers.authorization),
    p = req.body;
  if (!auth || auth.role !== "Caja" || auth.box !== p?.box)
    return res.code(403).send({ error: "Caja sin autorización" });
  if (!db) return res.code(503).send({ error: "MongoDB sin configurar" });
  if (
    !Number.isSafeInteger(p.version) ||
    p.version < 0 ||
    p.report?.box !== p.box ||
    !Array.isArray(p.report.sales) ||
    !Array.isArray(p.events) ||
    p.events.some(
      (e) =>
        !e ||
        !Number.isSafeInteger(e.seq) ||
        e.seq < 1 ||
        e.seq > p.version ||
        typeof e.actor !== "string" || !e.actor ||
        typeof e.action !== "string" ||
        typeof e.time !== "string" ||
        typeof e.id !== "string" || !uuid.test(e.id) ||
        !validPayload(e.payload),
    )
  )
    return res.code(400).send({ error: "Envío inválido" });
  try {
    await db.sync(p);
    return { box: p.box, version: p.version, accepted: p.events.length };
  } catch (error) {
    if (error instanceof SyncConflict) return res.code(409).send({ error: error.message });
    throw error;
  }
});
server.get("/api/reports", async (req, res) => {
  const auth = identity(req.headers.authorization);
  if (!auth || !["Encargado", "Administrador"].includes(auth.role))
    return res.code(403).send({ error: "Consulta sin autorización" });
  if (!db) return res.code(503).send({ error: "MongoDB sin configurar" });
  res.header("Cache-Control", "no-store");
  return db.listReports();
});
const ui = resolve(import.meta.dirname, "../../dist");
if (existsSync(ui)) {
  await server.register(staticFiles, { root: ui });
  server.get("/remote.html", (_req, res) => res.sendFile("index.html"));
}
await server.listen({
  host: process.env.HOST || "127.0.0.1",
  port: Number(process.env.PORT || 3000),
});
