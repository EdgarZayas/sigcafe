import Fastify from "fastify";
import staticFiles from "@fastify/static";
import cookie from "@fastify/cookie";
import { connect, SyncConflict, type Packet } from "./storage.js";
import { projectState, type RegisterState, type Role, type Row } from "./domain.js";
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
const validEventTime = (value: unknown): value is string =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(`${value.replace(" ", "T")}Z`));
function validState(state: Packet["state"], box: string): boolean {
  return Boolean(state && state.box === box && [
    "products", "items", "recipe", "sales", "lines", "shifts", "movements", "withdrawals", "refunds", "users",
  ].every(key => Array.isArray(state[key])));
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
await server.register(cookie);
server.addHook("onClose", async () => { await db?.close(); });
server.get("/health", async () => ({
  status: "ok",
  storage: db ? "mongodb" : "sin configurar",
}));
server.get("/api/auth/status", async () => ({
  setup: db ? !(await db.hasUsers()) : true,
}));
server.get("/api/auth/boxes", async () => db?.listUserBoxes() ?? []);
server.get("/api/auth/desktop-status", async (req, res) => {
  const auth = identity(req.headers.authorization);
  if (!auth || auth.role !== "Caja" || !auth.box)
    return res.code(403).send({ error: "Caja sin autorización" });
  if (!db) return res.code(503).send({ error: "MongoDB sin configurar" });
  return { box: auth.box, hasUsers: await db.hasUsers(auth.box) };
});
server.post<{ Body: { name: string; password: string } }>("/api/auth/bootstrap", async (req, res) => {
  const auth = identity(req.headers.authorization);
  if (!auth || auth.role !== "Caja" || !auth.box)
    return res.code(403).send({ error: "Se requiere una caja autorizada para la activación inicial" });
  if (!db) return res.code(503).send({ error: "MongoDB sin configurar" });
  const { name, password } = req.body ?? {};
  if (typeof name !== "string" || !name.trim() || name.trim().length > 128 ||
      typeof password !== "string" || Array.from(password).length > 1024)
    return res.code(400).send({ error: "Usuario y contraseña requeridos" });
  try {
    return await db.bootstrapAdmin(auth.box, name, password);
  } catch (error) {
    if (error instanceof SyncConflict) return res.code(409).send({ error: error.message });
    return res.code(400).send({ error: error instanceof Error ? error.message : "No se pudo activar la caja" });
  }
});
server.post<{ Body: { name: string; password: string } }>("/api/auth/desktop-login", async (req, res) => {
  const auth = identity(req.headers.authorization);
  if (!auth || auth.role !== "Caja" || !auth.box)
    return res.code(403).send({ error: "Caja sin autorización" });
  if (!db) return res.code(503).send({ error: "MongoDB sin configurar" });
  const { name, password } = req.body ?? {};
  if (typeof name !== "string" || !name.trim() || name.trim().length > 128 ||
      typeof password !== "string" || Array.from(password).length > 1024)
    return res.code(400).send({ error: "Usuario y contraseña requeridos" });
  const user = await db.verifyUser(auth.box, name, password);
  if (!user) return res.code(401).send({ error: "Usuario o contraseña incorrectos" });
  return user;
});
server.post<{ Body: { box: string; name: string; password: string } }>("/api/auth/login", async (req, res) => {
  if (!db) return res.code(503).send({ error: "MongoDB sin configurar" });
  const { box, name, password } = req.body ?? {};
  if (typeof box !== "string" || box.length > 256 || typeof name !== "string" || name.length > 128 ||
      typeof password !== "string" || Array.from(password).length > 1024)
    return res.code(400).send({ error: "Caja, usuario y contraseña requeridos" });
  const result = await db.login(box, name, password);
  if (!result) return res.code(401).send({ error: "Usuario o contraseña incorrectos" });
  res.setCookie("sigcafe_session", result.token, {
    path: "/", httpOnly: true, secure: process.env.NODE_ENV === "production",
    sameSite: "strict", maxAge: 7 * 24 * 60 * 60,
  });
  return { box: result.box, user: result.user, role: result.role };
});
server.get("/api/auth/me", async (req, res) => {
  const session = await db?.session(req.cookies.sigcafe_session);
  if (!session) return res.code(401).send({ error: "Inicia sesión" });
  return session;
});
server.get("/api/state", async (req, res) => {
  const session = await db?.session(req.cookies.sigcafe_session);
  if (!session) return res.code(401).send({ error: "Inicia sesión" });
  if (!db) return res.code(503).send({ error: "MongoDB sin configurar" });
  const state = await db.state(session.box);
  if (!state) return res.code(404).send({ error: "La caja aún no sincroniza su estado" });
  return projectState(state as RegisterState, session.user, session.role as Role);
});
server.get("/api/version", async (req, res) => {
  const bearer = identity(req.headers.authorization);
  const session = bearer ? null : await db?.session(req.cookies.sigcafe_session);
  const auth = bearer ?? session;
  if (!auth || typeof auth.box !== "string" || (bearer && bearer.role !== "Caja"))
    return res.code(401).send({ error: "Acceso denegado" });
  if (!db) return res.code(503).send({ error: "MongoDB sin configurar" });
  res.header("Cache-Control", "no-store");
  return { box: auth.box, ...await db.version(auth.box) };
});
server.get("/api/updates", async (req, reply) => {
  const bearer = identity(req.headers.authorization);
  const session = bearer ? null : await db?.session(req.cookies.sigcafe_session);
  const box = bearer?.role === "Caja" ? bearer.box : session?.box;
  if (!box) return reply.code(401).send({ error: "Inicia sesión" });
  if (!db) return reply.code(503).send({ error: "MongoDB sin configurar" });
  reply.hijack();
  const response = reply.raw;
  response.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  response.write("retry: 5000\n\n");
  let closed = false;
  let keepAlive: NodeJS.Timeout | undefined;
  let notifyTimer: NodeJS.Timeout | undefined;
  let pendingVersion = 0;
  const unsubscribe = db.subscribe(box, version => {
    if (closed) return;
    pendingVersion = Math.max(pendingVersion, version);
    if (notifyTimer) clearTimeout(notifyTimer);
    notifyTimer = setTimeout(() => {
      notifyTimer = undefined;
      if (!closed) response.write(`event: changed\ndata: ${JSON.stringify({ box, version: pendingVersion })}\n\n`);
    }, 200);
  });
  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (keepAlive) clearInterval(keepAlive);
    if (notifyTimer) clearTimeout(notifyTimer);
    unsubscribe();
  };
  response.on("close", cleanup);
  req.raw.on("aborted", cleanup);
  let checkingSession = false;
  keepAlive = setInterval(async () => {
    if (closed || checkingSession) return;
    if (bearer) { response.write(": keep-alive\n\n"); return; }
    checkingSession = true;
    try {
      const active = await db.session(req.cookies.sigcafe_session);
      if (!active || active.box !== box) {
        response.write("event: session-expired\ndata: {}\n\n");
        cleanup();
        response.end();
      } else {
        response.write(": keep-alive\n\n");
      }
    } catch {
      response.write(": keep-alive\n\n");
    } finally {
      checkingSession = false;
    }
  }, 20_000);
  try {
    const current = await db.version(box);
    response.write(`event: changed\ndata: ${JSON.stringify({ box, version: current.version })}\n\n`);
  } catch {
    cleanup();
    response.end();
  }
});
server.post<{ Body: { action: string; args: Row; id: string } }>("/api/operate", async (req, res) => {
  const session = await db?.session(req.cookies.sigcafe_session);
  if (!session) return res.code(401).send({ error: "Inicia sesión" });
  if (!db) return res.code(503).send({ error: "MongoDB sin configurar" });
  const body = req.body;
  if (!body || typeof body.action !== "string" || !body.args || typeof body.args !== "object" || Array.isArray(body.args) || !uuid.test(body.id))
    return res.code(400).send({ error: "Operación inválida" });
  try {
    return await db.operate(session.box, session.user, session.role as Role, body.action, body.args, body.id);
  } catch (error) {
    if (error instanceof SyncConflict) return res.code(409).send({ error: error.message });
    if (error instanceof Error && error.message === "Operación sin autorización")
      return res.code(403).send({ error: error.message });
    return res.code(400).send({ error: error instanceof Error ? error.message : "Operación inválida" });
  }
});
server.post("/api/auth/logout", async (req, res) => {
  await db?.logout(req.cookies.sigcafe_session);
  res.clearCookie("sigcafe_session", {
    path: "/", sameSite: "strict", secure: process.env.NODE_ENV === "production",
  });
  return res.code(204).send();
});
server.post<{ Body: { box: string; version: number; users?: Packet["users"]; state?: Packet["state"] } }>(
  "/api/heartbeat",
  async (req, res) => {
    const auth = identity(req.headers.authorization),
      p = req.body;
    if (auth?.role !== "Caja" || auth.box !== p?.box)
      return res.code(403).send({ error: "Acceso denegado" });
    if (!db) return res.code(503).send({ error: "MongoDB sin configurar" });
    if (!Number.isSafeInteger(p.version) || p.version < 0 ||
        (p.state !== undefined && !validState(p.state, p.box)))
      return res.code(400).send({ error: "Actualización de caja inválida" });
    if (p.users !== undefined && (!Array.isArray(p.users) || p.users.some((u) =>
      !u || typeof u.name !== "string" || typeof u.role !== "string" || typeof u.hash !== "string"
    ))) return res.code(400).send({ error: "Usuarios sincronizados inválidos" });
    if (!(await db.heartbeat(p.box, p.version, p.users, p.state)))
      return res.code(409).send({ error: "Versión central incompatible" });
    return { box: p.box, version: p.version, accepted: 0 };
  },
);
server.get("/api/pull", async (req, res) => {
  const auth = identity(req.headers.authorization);
  if (!auth || auth.role !== "Caja" || !auth.box)
    return res.code(403).send({ error: "Caja sin autorización" });
  if (!db) return res.code(503).send({ error: "MongoDB sin configurar" });
  const snapshot = await db.cloudSnapshot(auth.box);
  if (!snapshot) return res.code(404).send({ error: "La caja aún no tiene una copia central" });
  res.header("Cache-Control", "no-store");
  return snapshot;
});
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
    (p.state !== undefined && !validState(p.state, p.box)) ||
    (p.users !== undefined && (!Array.isArray(p.users) || p.users.some((u) =>
      !u || typeof u.name !== "string" || typeof u.role !== "string" || typeof u.hash !== "string"
    ))) ||
    p.events.some(
      (e) =>
        !e ||
        !Number.isSafeInteger(e.seq) ||
        e.seq < 1 ||
        e.seq > p.version ||
        typeof e.actor !== "string" || !e.actor ||
        typeof e.action !== "string" ||
        !validEventTime(e.time) ||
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
  const bearer = identity(req.headers.authorization);
  const session = bearer ? null : await db?.session(req.cookies.sigcafe_session);
  const auth = bearer ?? session;
  if (!auth || !["Encargado", "Administrador"].includes(auth.role))
    return res.code(403).send({ error: "Consulta sin autorización" });
  if (!db) return res.code(503).send({ error: "MongoDB sin configurar" });
  res.header("Cache-Control", "no-store");
  return db.listReports(session && !bearer ? session.box : undefined);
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
