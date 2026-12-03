import { Binary, MongoClient, MongoServerError, type ClientSession } from "mongodb";
import argon2 from "argon2";
import { createHash, randomBytes } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { applyOperation, eventPayload, projectState, reportFromState, validPassword, type RegisterState, type Role, type Row } from "./domain.js";

export type Event = {
  seq: number;
  id: string;
  action: string;
  actor: string;
  time: string;
  payload: string;
};

export type Packet = {
  box: string;
  version: number;
  events: Event[];
  report: Record<string, unknown>;
  users?: Array<{ name: string; role: string; hash: string }>;
  state?: Record<string, unknown>;
};

export class SyncConflict extends Error {}

type Report = { _id: string; version: number; updated: Date; receivedAt?: Date };
type StoredEvent = Omit<Event, "payload"> & { box: string; payload: unknown };
type ReportPart = { box: string; index: number; data: Binary };
type CloudUser = { _id: string; box: string; name: string; role: string; hash: string };
type LoginSession = { _id: string; box: string; user: string; userKey: string; role: string; expiresAt: Date };

// A complete legacy report can exceed MongoDB's 16 MiB per document.
const partSize = 8 * 1024 * 1024;
const transactionOptions = {
  readConcern: { level: "snapshot" as const },
  writeConcern: { w: "majority" as const },
};
const stateMetadata = (state: Record<string, unknown>) => Object.fromEntries(
  ["box", "products", "recipe", "users", "pending", "lastSync", "readAt", "lastBackup", "backupFolder"]
    .filter(key => key in state)
    .map(key => [key, state[key]]),
);

export async function connect(uri: string, database?: string) {
  const client = new MongoClient(uri);
  const db = client.db(database);
  const events = db.collection<StoredEvent>("register_events");
  const reports = db.collection<Report>("register_reports");
  const parts = db.collection<ReportPart>("register_report_parts");
  const users = db.collection<CloudUser>("register_users");
  const sessions = db.collection<LoginSession>("register_sessions");
  const bootstraps = db.collection<{ _id: string; userKey: string; createdAt: Date }>("register_bootstraps");
  const states = db.collection<{ _id: string; value: Record<string, unknown> }>("register_states");
  const reportChanges = reports.watch([], { fullDocument: "updateLookup" });
  const subscribers = new Map<string, Set<(version: number) => void>>();
  reportChanges.on("change", change => {
    if (!("documentKey" in change)) return;
    const box = String(change.documentKey._id ?? "");
    const fullDocument = "fullDocument" in change ? change.fullDocument : undefined;
    const updatedFields = "updateDescription" in change ? change.updateDescription?.updatedFields : undefined;
    const version = fullDocument?.version;
    const versionChanged = change.operationType === "insert" || change.operationType === "replace" ||
      (change.operationType === "update" && Object.hasOwn(updatedFields ?? {}, "version"));
    if (!box || !Number.isSafeInteger(version) || !versionChanged) return;
    for (const listener of subscribers.get(box) ?? []) listener(version as number);
  });
  reportChanges.on("error", error => console.error("MongoDB change stream error", error));
  async function readState(box: string, session: ClientSession) {
    const stored = await states.findOne({ _id: box }, { session });
    if (!stored) return null;
    const documents = await parts.find({ box }, { session }).sort({ index: 1 }).toArray();
    if (!documents.length) return null;
    const report = JSON.parse(Buffer.concat(documents.map(p => p.data.value())).toString("utf8"));
    return { ...stored.value, ...report } as RegisterState;
  }
  async function updateUsers(box: string, sourceUsers: Packet["users"] | undefined, session: ClientSession) {
    for (const user of sourceUsers ?? []) {
      const name = user.name.trim(), userKey = user.name.trim().toLowerCase();
      if (!name || name.length > 128 || !["Cajero", "Encargado", "Administrador"].includes(user.role))
        throw new Error("Usuario sincronizado inválido");
      if (!user.hash.startsWith("$argon2")) throw new Error("Hash de usuario inválido");
      const filter = { _id: `${box}:${userKey}` };
      const current = await users.findOne(filter, { session });
      if (current && (current.hash !== user.hash || current.role !== user.role))
        await sessions.deleteMany({ box, userKey }, { session });
      await users.updateOne(
        filter,
        { $set: { box, name, role: user.role, hash: user.hash } },
        { session, upsert: true },
      );
    }
  }
  async function ensureCollection(name: string) {
    try {
      await db.createCollection(name);
    } catch (error) {
      if (!(error instanceof MongoServerError && error.code === 48)) throw error;
    }
  }
  try {
    const topology = await db.command({ hello: 1 });
    if (!topology.setName && topology.msg !== "isdbgrid")
      throw new Error("MongoDB requiere un conjunto de réplicas o un clúster fragmentado");
    await events.createIndexes([
      { key: { box: 1, id: 1 }, unique: true },
      { key: { box: 1, seq: 1 }, unique: true },
    ]);
    await parts.createIndex({ box: 1, index: 1 }, { unique: true });
    await sessions.createIndexes([
      { key: { expiresAt: 1 }, expireAfterSeconds: 0 },
      { key: { box: 1, userKey: 1 } },
    ]);
    await Promise.all([
      "register_reports",
      "register_users",
      "register_sessions",
      "register_bootstraps",
      "register_states",
    ].map(ensureCollection));
  } catch (error) {
    if (!(error instanceof MongoServerError && error.code === 48)) {
      await client.close();
      throw error;
    }
  }

  return {
    async close() {
      await reportChanges.close();
      await client.close();
    },
    subscribe(box: string, listener: (version: number) => void) {
      let listeners = subscribers.get(box);
      if (!listeners) { listeners = new Set(); subscribers.set(box, listeners); }
      listeners.add(listener);
      return () => {
        listeners?.delete(listener);
        if (!listeners?.size) subscribers.delete(box);
      };
    },
    async version(box: string) {
      const report = await reports.findOne({ _id: box }, { projection: { version: 1 } });
      if (!report) return { exists: false, version: 0, ready: false };
      const state = await states.findOne({ _id: box }, { projection: { _id: 1 } });
      return { exists: true, version: report.version, ready: Boolean(state) };
    },
    async hasUsers(box?: string) {
      return box
        ? (await users.countDocuments({ box })) > 0
        : (await users.estimatedDocumentCount()) > 0;
    },
    async listUserBoxes() {
      return users.distinct("box", { role: { $in: ["Encargado", "Administrador"] } });
    },
    async bootstrapAdmin(box: string, name: string, password: string) {
      if (!validPassword(password)) throw new Error("Usa al menos diez caracteres");
      const normalizedName = name.trim().toLowerCase();
      if (!normalizedName || name.trim().length > 128) throw new Error("Nombre de usuario inválido");
      try {
        return await client.withSession(session => session.withTransaction(async () => {
          const options = { session };
          const pending = await bootstraps.findOne({ _id: box }, options);
          if (pending) {
            if (pending.userKey === normalizedName)
              return { box, user: name.trim(), role: "Administrador" as const };
            throw new SyncConflict("La activación inicial de esta caja ya está reservada.");
          }
          const existing = await users.find({ box }, options).toArray();
          if (existing.length || await reports.findOne({ _id: box }, options))
            throw new SyncConflict("La caja ya tiene cuentas en la nube; inicia sesión o contacta al administrador.");
          await bootstraps.insertOne({ _id: box, userKey: normalizedName, createdAt: new Date() }, options);
          return { box, user: name.trim(), role: "Administrador" as const };
        }, transactionOptions));
      } catch (error) {
        if (error instanceof MongoServerError && error.code === 11000)
          throw new SyncConflict("La activación inicial ya se realizó; inicia sesión con la cuenta administradora.");
        throw error;
      }
    },
    async login(box: string, name: string, password: string) {
      const normalizedName = name.trim().toLowerCase();
      const user = await users.findOne({ _id: `${box}:${normalizedName}` });
      if (!user) return null;
      try {
        if (!(await argon2.verify(user.hash, password))) return null;
      } catch {
        return null;
      }
      const token = randomBytes(32).toString("base64url");
      const tokenHash = createHash("sha256").update(token).digest("hex");
      await sessions.insertOne({
        _id: tokenHash,
        box,
        user: user.name,
        userKey: normalizedName,
        role: user.role,
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      });
      return { token, box, user: user.name, role: user.role };
    },
    async verifyUser(box: string, name: string, password: string) {
      const normalizedName = name.trim().toLowerCase();
      const user = await users.findOne({ _id: `${box}:${normalizedName}` });
      if (!user) return null;
      try {
        if (!(await argon2.verify(user.hash, password))) return null;
      } catch {
        return null;
      }
      return { box, user: user.name, role: user.role };
    },
    async session(token?: string) {
      if (!token) return null;
      const tokenHash = createHash("sha256").update(token).digest("hex");
      const session = await sessions.findOne({ _id: tokenHash, expiresAt: { $gt: new Date() } });
      return session ? { box: session.box, user: session.user, role: session.role } : null;
    },
    async logout(token?: string) {
      if (!token) return;
      const tokenHash = createHash("sha256").update(token).digest("hex");
      await sessions.deleteOne({ _id: tokenHash });
    },
    async state(box: string) {
      return client.withSession(session => session.withTransaction(
        () => readState(box, session), transactionOptions,
      ));
    },
    async cloudSnapshot(box: string) {
      return client.withSession((session) => session.withTransaction(async () => {
        const options = { session };
        const state = await readState(box, session);
        const report = await reports.findOne({ _id: box }, options);
        const sourceUsers = await users.find({ box }, options).sort({ name: 1 }).toArray();
        const sourceEvents = await events.find({ box }, options).sort({ seq: 1 }).toArray();
        if (!state || !report) return null;
        return {
          box,
          version: report.version,
          state,
          users: sourceUsers.map(({ name, role, hash }) => ({ name, role, hash })),
          events: sourceEvents.map(({ seq, id, action, actor, time, payload }) => ({
            seq, id, action, actor, time, payload,
          })),
        };
      }, transactionOptions));
    },
    async heartbeat(box: string, version: number, sourceUsers?: Packet["users"], state?: Packet["state"]) {
      return client.withSession((session) => session.withTransaction(async () => {
        const current = await reports.findOne({ _id: box, version }, { session });
        if (!current) return false;
        await updateUsers(box, sourceUsers, session);
        if (state) {
          await states.updateOne(
            { _id: box },
            { $set: { value: stateMetadata(state) } },
            { session, upsert: true },
          );
        }
        await reports.updateOne({ _id: box, version }, { $set: { updated: new Date() } }, { session });
        return true;
      }, transactionOptions));
    },
    async operate(box: string, actor: string, role: Role, action: string, input: Row, id: string) {
      if (action === "user" && !validPassword(input.password))
        throw new Error("Usa al menos diez caracteres");
      const passwordHash = action === "user" ? await argon2.hash(input.password as string) : null;
      const payload = eventPayload(action, input);
      const eventValue = JSON.parse(payload) as unknown;
      try {
        return await client.withSession((session) => session.withTransaction(async () => {
        const options = { session };
        const prior = await events.findOne({ box, id: id.toLowerCase() }, options);
        if (prior) {
          if (prior.actor !== actor || prior.action !== action || !isDeepStrictEqual(prior.payload, eventValue))
            throw new SyncConflict("El identificador corresponde a otra operación");
          const stored = await readState(box, session);
          if (!stored) throw new SyncConflict("Falta el estado central de la caja");
          return projectState(stored, actor, role);
        }
        const state = await readState(box, session);
        const current = await reports.findOne({ _id: box }, options);
        if (!state || !current) throw new SyncConflict("La caja aún no ha sincronizado sus datos");
        const nextSequence = current.version + 1;
        const { state: next, at } = applyOperation(state, actor, role, action, input, id.toLowerCase());
        const nextState = { ...next, pending: 0, lastSync: at, readAt: at };
        if (action === "user" && passwordHash) {
          const name = String(input.name).trim();
          await users.updateOne(
            { _id: `${box}:${name.toLowerCase()}` },
            { $set: { box, name, role: String(input.role), hash: passwordHash } },
            { ...options, upsert: true },
          );
          await sessions.deleteMany({ box, userKey: name.toLowerCase() }, options);
        }
        await events.insertOne({
          box, id: id.toLowerCase(), seq: nextSequence, action, actor, time: at, payload: eventValue,
        }, options);
        const reportBytes = Buffer.from(JSON.stringify(reportFromState(nextState)));
        await parts.deleteMany({ box }, options);
        const documents: ReportPart[] = [];
        for (let offset = 0; offset < reportBytes.length; offset += partSize)
          documents.push({ box, index: documents.length, data: new Binary(reportBytes.subarray(offset, offset + partSize)) });
        await parts.insertMany(documents, options);
        await states.updateOne({ _id: box }, { $set: { value: stateMetadata(nextState) } }, options);
        await reports.updateOne(
          { _id: box, version: current.version },
          { $set: { version: nextSequence, updated: new Date(), receivedAt: current.receivedAt ?? new Date() } },
          options,
        );
        return projectState(nextState, actor, role);
        }, transactionOptions));
      } catch (error) {
        if (error instanceof MongoServerError && (error.code === 11000 || error.code === 112))
          throw new SyncConflict("Otra operación llegó al mismo tiempo. Actualiza la caja e inténtalo de nuevo.");
        throw error;
      }
    },
    async sync(packet: Packet) {
      const { box, version } = packet;
      const report = Buffer.from(JSON.stringify(packet.report));
      const records: StoredEvent[] = packet.events.map((e) => ({
        box, id: e.id.toLowerCase(), seq: e.seq, action: e.action,
        actor: e.actor, time: e.time, payload: JSON.parse(e.payload),
      }));
      // A concurrent first sync can race on the report's unique _id. Retry
      // that initial insert against a fresh snapshot, after the winner commits.
      for (let attempt = 0; ; attempt++) {
        let creating = false;
        try {
          await client.withSession((session) => session.withTransaction(async () => {
            const options = { session };
            const current = await reports.findOne({ _id: box }, options);
            const bootstrap = current
              ? null
              : await bootstraps.findOne({ _id: box }, options);
            if (bootstrap) {
              const initialAdmin = packet.users?.find(user =>
                user.name.trim().toLowerCase() === bootstrap.userKey && user.role === "Administrador",
              );
              if (!initialAdmin)
                throw new SyncConflict("El primer envío debe incluir la cuenta administradora autorizada.");
            }
            let lastSequence = current?.version ?? 0;
            if (current && packet.events.some(event => event.seq <= current.version)) {
              let state = await readState(box, session);
              if (!state) throw new SyncConflict("Falta el estado central para conciliar operaciones locales");
              let changed = false;
              for (const event of packet.events) {
                const id = event.id.toLowerCase(), payload = JSON.parse(event.payload) as Row;
                const original = await events.findOne({ box, id }, options);
                if (original) {
                  if (original.actor !== event.actor || original.action !== event.action ||
                      !isDeepStrictEqual(original.payload, payload))
                    throw new SyncConflict("El identificador corresponde a otra operación");
                  continue;
                }
                const user = state.users.find(candidate => candidate.name.toLowerCase() === event.actor.toLowerCase());
                if (!user) throw new SyncConflict(`No se puede conciliar: el usuario ${event.actor} ya no existe`);
                const args = { ...payload };
                if (event.action === "product" && typeof args.image === "string" && args.image.startsWith("sha256:")) {
                  const products = packet.state?.products;
                  const product = Array.isArray(products)
                    ? (products as Row[]).find(candidate => candidate.id === args.id)
                    : undefined;
                  if (!product || typeof product.image !== "string" || !product.image.startsWith("data:image/webp;base64,"))
                    throw new SyncConflict("No se puede conciliar la imagen del producto; la caja conserva el cambio pendiente");
                  args.image = product.image;
                }
                let applied: ReturnType<typeof applyOperation>;
                try {
                  applied = applyOperation(state, event.actor, user.role as Role, event.action, args, id, event.time);
                } catch (error) {
                  throw new SyncConflict(`No se pudo conciliar la operación local ${id}: ${error instanceof Error ? error.message : "operación inválida"}`);
                }
                state = applied.state;
                lastSequence += 1;
                await events.insertOne({
                  box, id, seq: lastSequence, action: event.action, actor: event.actor,
                  time: event.time, payload,
                }, options);
                changed = true;
              }
              await updateUsers(box, packet.users, session);
              if (changed) {
                state.pending = 0;
                state.lastSync = new Date().toISOString().replace("T", " ").slice(0, 19);
                state.readAt = state.lastSync;
                const reportBytes = Buffer.from(JSON.stringify(reportFromState(state)));
                await parts.deleteMany({ box }, options);
                const documents: ReportPart[] = [];
                for (let offset = 0; offset < reportBytes.length; offset += partSize)
                  documents.push({ box, index: documents.length, data: new Binary(reportBytes.subarray(offset, offset + partSize)) });
                await parts.insertMany(documents, options);
                await states.updateOne({ _id: box }, { $set: { value: stateMetadata(state) } }, options);
                await reports.updateOne(
                  { _id: box, version: current.version },
                  { $set: { version: lastSequence, updated: new Date() } },
                  options,
                );
              }
              return lastSequence;
            }
            if (lastSequence > version)
              throw new SyncConflict("La caja tiene una versión anterior al servidor");

            const updated = new Date();
            if (current) {
              const metadata = version === current.version ? { updated } : { version, updated, receivedAt: updated };
              await reports.updateOne({ _id: box }, { $set: metadata }, options);
            } else {
              creating = true;
              await reports.insertOne({ _id: box, version, updated, receivedAt: updated }, options);
              creating = false;
            }

            for (const record of records) {
              if (record.seq > lastSequence + 1)
                throw new SyncConflict("Faltan operaciones anteriores");
              const original = await events.findOne(
                { box, $or: [{ id: record.id }, { seq: record.seq }] },
                { ...options, projection: { _id: 0 } },
              );
              if (original) {
                // BSON object field order should not change replay semantics.
                if (!isDeepStrictEqual(original, record))
                  throw new SyncConflict("El identificador corresponde a otra operación");
              } else {
                await events.insertOne({ ...record }, options);
              }
              lastSequence = Math.max(lastSequence, record.seq);
            }
            await updateUsers(box, packet.users, session);
            if (bootstrap) await bootstraps.deleteOne({ _id: box }, options);
            if (packet.state) {
              const syncedState = {
                ...packet.state,
                pending: 0,
                lastSync: new Date().toISOString().replace("T", " ").slice(0, 19),
              };
              await states.updateOne(
                { _id: box },
                { $set: { value: stateMetadata(syncedState) } },
                { ...options, upsert: true },
              );
            }
            if (lastSequence !== version)
              throw new SyncConflict("La versión no coincide con los eventos");
            if (current?.version === version) return;

            await parts.deleteMany({ box }, options);
            const documents: ReportPart[] = [];
            for (let offset = 0; offset < report.length; offset += partSize) {
              documents.push({
                box, index: documents.length,
                data: new Binary(report.subarray(offset, offset + partSize)),
              });
            }
            await parts.insertMany(documents, options);
          }, transactionOptions));
          return version;
        } catch (error) {
          if (!(creating && attempt < 2 && error instanceof MongoServerError && error.code === 11000))
            throw error;
        }
      }
    },
    async listReports(box?: string) {
      return client.withSession((session) => session.withTransaction(async () => {
        const result = [];
        for await (const { _id: reportBox, updated, receivedAt } of reports.find(box ? { _id: box } : {}, { session }).sort({ _id: 1 })) {
          const documents = await parts.find({ box: reportBox }, { session }).sort({ index: 1 }).toArray();
          const data = JSON.parse(Buffer.concat(documents.map((p) => p.data.value())).toString("utf8"));
          result.push({ box: reportBox, updated, receivedAt: receivedAt ?? null, data });
        }
        return result;
      }, transactionOptions));
    },
  };
}
