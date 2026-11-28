import { Binary, MongoClient, MongoServerError } from "mongodb";
import { isDeepStrictEqual } from "node:util";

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
};

export class SyncConflict extends Error {}

type Report = { _id: string; version: number; updated: Date; receivedAt?: Date };
type StoredEvent = Omit<Event, "payload"> & { box: string; payload: unknown };
type ReportPart = { box: string; index: number; data: Binary };

// A complete legacy report can exceed MongoDB's 16 MiB per document.
const partSize = 8 * 1024 * 1024;
const transactionOptions = {
  readConcern: { level: "snapshot" as const },
  writeConcern: { w: "majority" as const },
};

export async function connect(uri: string, database?: string) {
  const client = new MongoClient(uri);
  const db = client.db(database);
  const events = db.collection<StoredEvent>("register_events");
  const reports = db.collection<Report>("register_reports");
  const parts = db.collection<ReportPart>("register_report_parts");
  try {
    const topology = await db.command({ hello: 1 });
    if (!topology.setName && topology.msg !== "isdbgrid")
      throw new Error("MongoDB requiere un conjunto de réplicas o un clúster fragmentado");
    await events.createIndexes([
      { key: { box: 1, id: 1 }, unique: true },
      { key: { box: 1, seq: 1 }, unique: true },
    ]);
    await parts.createIndex({ box: 1, index: 1 }, { unique: true });
    await db.createCollection("register_reports");
  } catch (error) {
    if (!(error instanceof MongoServerError && error.code === 48)) {
      await client.close();
      throw error;
    }
  }

  return {
    close: () => client.close(),
    async heartbeat(box: string, version: number) {
      const result = await reports.updateOne(
        { _id: box, version },
        { $set: { updated: new Date() } },
      );
      return result.matchedCount === 1;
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
            let lastSequence = current?.version ?? 0;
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
          return;
        } catch (error) {
          if (!(creating && attempt < 2 && error instanceof MongoServerError && error.code === 11000))
            throw error;
        }
      }
    },
    async listReports() {
      return client.withSession((session) => session.withTransaction(async () => {
        const result = [];
        for await (const { _id: box, updated, receivedAt } of reports.find({}, { session }).sort({ _id: 1 })) {
          const documents = await parts.find({ box }, { session }).sort({ index: 1 }).toArray();
          const data = JSON.parse(Buffer.concat(documents.map((p) => p.data.value())).toString("utf8"));
          result.push({ box, updated, receivedAt: receivedAt ?? null, data });
        }
        return result;
      }, transactionOptions));
    },
  };
}
