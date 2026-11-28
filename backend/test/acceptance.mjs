import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { MongoClient } from "mongodb";
const root = fileURLToPath(new URL("../../", import.meta.url));
if (!process.env.SIGCAFE_TEST_MONGODB_URI)
  throw Error("Define SIGCAFE_TEST_MONGODB_URI con una base de pruebas");
const box = randomUUID(),
  roles = ["Caja", "Cajero", "Encargado", "Administrador"];
const credentials = roles.map((role) => ({ role, token: randomUUID(), box }));
const port = process.env.SIGCAFE_TEST_PORT || "39187",
  url = "http://127.0.0.1:" + port;
const env = {
  ...process.env,
  PORT: port,
  HOST: "127.0.0.1",
  MONGODB_URI: process.env.SIGCAFE_TEST_MONGODB_URI,
  MONGODB_DB: "sigcafe_test_" + box.replaceAll("-", ""),
  SIGCAFE_CREDENTIALS: JSON.stringify(credentials),
};
const api = spawn(process.execPath, ["backend/dist/server.js"], {
  cwd: root,
  env,
  stdio: ["ignore", "ignore", "inherit"],
});
const client = new MongoClient(env.MONGODB_URI);
const db = client.db(env.MONGODB_DB);
try {
  let ready = false;
  for (let i = 0; i < 50; i++) {
    if (api.exitCode !== null) throw Error("No arrancó la API de pruebas");
    try {
      ready = (await fetch(url + "/health")).ok;
    } catch {}
    if (ready) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  assert(ready);
  const cargo = spawn(
    "cargo",
    ["test", "--lib", "acceptance", "--", "--nocapture"],
    {
      cwd: root + "/src-tauri",
      env: {
        ...process.env,
        SIGCAFE_E2E_BOX: box,
        SIGCAFE_API: url,
        SIGCAFE_BOX_TOKEN: credentials[0].token,
      },
      stdio: "inherit",
    },
  );
  assert.equal(await new Promise((r) => cargo.on("exit", r)), 0);
  for (const [i, account] of credentials.entries()) {
    const headers = { authorization: "Bearer " + account.token };
    const res = await fetch(url + "/api/reports", { headers });
    assert.equal(res.status, i < 2 ? 403 : 200);
    if (i >= 2) {
      const row = (await res.json()).find((r) => r.box === box);
      assert.equal(row.data.sales.length, 1);
      assert.equal(row.data.sales[0].total, 7500);
      assert.equal(row.data.shifts[0].expected, 57500);
      assert.equal(row.data.shifts[0].counted, 57000);
    }
    if (i > 0)
      assert.equal(
        (
          await fetch(url + "/api/sync", {
            method: "POST",
            headers: { ...headers, "content-type": "application/json" },
            body: JSON.stringify({ box }),
          })
        ).status,
        403,
      );
  }
  assert.equal(
    await db.collection("register_events").countDocuments({ box, action: "sell" }),
    1,
  );
  const latest = await db.collection("register_reports").findOne({ _id: box });
  const last = await db.collection("register_events").findOne({ box, seq: latest.version });
  const send = (version, events) => fetch(url + "/api/sync", {
    method: "POST",
    headers: {
      authorization: "Bearer " + credentials[0].token,
      "content-type": "application/json",
    },
    body: JSON.stringify({ box, version, events, report: { box, sales: [] } }),
  });
  const next = { ...last, id: randomUUID(), seq: latest.version + 1, payload: "{}" };
  const gap = { ...next, id: randomUUID(), seq: next.seq + 2 };
  assert.equal((await send(gap.seq, [next, gap])).status, 409);
  assert.equal(await db.collection("register_events").countDocuments({ box, id: next.id }), 0);
  assert.equal((await db.collection("register_reports").findOne({ _id: box })).version, latest.version);
  assert.equal((await send(latest.version, [{ ...last, payload: "null" }])).status, 409);
  console.log(
    "Aceptación MongoDB: un cobro de $75, corte de -$5, reenvío y permisos verificados.",
  );
} finally {
  api.kill();
  try {
    await db.dropDatabase();
  } finally {
    await client.close();
  }
}
