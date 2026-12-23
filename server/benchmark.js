// Measures a RippleCore server in a temporary folder, so your real database.db is never touched.
//   node benchmark.js                 current server
//   node benchmark.js old_server.js   another version of server.js, saved in this folder
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");
const { performance } = require("perf_hooks");
const sqlite3 = require("sqlite3");

const PORT = 4555;
const URL = `http://127.0.0.1:${PORT}`;
const SECRET = "benchmark-secret";
const PASSWORD = "benchmark-password";
const PAYMENTS = 1000;
const WORKERS = 50;
const ROWS = 100000;

const serverFile = path.resolve(__dirname, process.argv[2] || "server.js");
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "ripplecore-"));

const query = (db, sql) =>
  new Promise((resolve, reject) => db.all(sql, (err, rows) => (err ? reject(err) : resolve(rows))));

async function sendWebhook(event, id) {
  const body = JSON.stringify({ event, payload: { payment_link: { entity: { id } } } });
  const signature = crypto.createHmac("sha256", SECRET).update(body).digest("hex");
  const res = await fetch(`${URL}/api/webhook/razorpay`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-razorpay-signature": signature },
    body,
  });
  await res.arrayBuffer();
  if (res.status !== 200) throw new Error(`Webhook returned ${res.status}`);
}

async function loadTransactions() {
  const res = await fetch(`${URL}/api/transactions?limit=50`, {
    headers: { Authorization: `Bearer ${PASSWORD}` },
  });
  const size = (await res.arrayBuffer()).byteLength;
  if (res.status !== 200) throw new Error(`Transactions returned ${res.status}`);
  return size;
}

async function measure(times, action) {
  const ms = [];
  for (let i = 0; i < times; i++) {
    const start = performance.now();
    await action(i);
    ms.push(performance.now() - start);
  }
  ms.sort((a, b) => a - b);
  const at = (p) => ms[Math.min(ms.length - 1, Math.floor(ms.length * p))].toFixed(1);
  return `median ${at(0.5)} ms, 95th percentile ${at(0.95)} ms`;
}

function shuffle(items) {
  let seed = 1; // fixed seed, so every version gets the same order
  for (let i = items.length - 1; i > 0; i--) {
    seed = (seed * 16807) % 2147483647;
    const j = seed % (i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

async function waitForServer() {
  for (let i = 0; i < 100; i++) {
    try {
      await loadTransactions();
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error("Server did not start");
}

async function main() {
  const server = spawn(process.execPath, [serverFile], {
    cwd: folder,
    stdio: ["ignore", "ignore", "inherit"],
    env: {
      ...process.env,
      PORT: String(PORT),
      RAZORPAY_KEY_ID: "x",
      RAZORPAY_KEY_SECRET: "x",
      RAZORPAY_WEBHOOK_SECRET: SECRET,
      DASHBOARD_PASSWORD: PASSWORD,
    },
  });
  let db;
  try {
    await waitForServer();
    db = new sqlite3.Database(path.join(folder, "database.db"));

    // 1. Every payment is paid, but events are repeated, conflicting and in random order.
    await query(db, `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<${PAYMENTS})
      INSERT INTO transactions (payment_link_id, amount) SELECT 'paid_' || i, 100 FROM n`);
    const events = [];
    for (let i = 1; i <= PAYMENTS; i++) {
      for (const name of ["paid", "paid", "expired", "cancelled"]) {
        events.push([`payment_link.${name}`, `paid_${i}`]);
      }
    }
    shuffle(events);
    const total = events.length;
    await Promise.all(
      Array.from({ length: WORKERS }, async () => {
        while (events.length) await sendWebhook(...events.pop());
      })
    );
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const [{ n }] = await query(db, "SELECT COUNT(*) n FROM transactions WHERE status='SUCCESS'");
    console.log(`Paid payments still marked SUCCESS after ${total} mixed events: ${n} of ${PAYMENTS}`);

    // 2. Speed with a large table.
    await query(db, `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<${ROWS})
      INSERT INTO transactions (payment_link_id, amount) SELECT 'big_' || i, 100 FROM n`);
    let size;
    console.log(`Dashboard load at ${ROWS} rows:`, await measure(30, async () => (size = await loadTransactions())),
      `| ${(size / 1024).toFixed(1)} KB`);
    console.log(`Webhook at ${ROWS} rows:`,
      await measure(300, (i) => sendWebhook("payment_link.paid", `big_${ROWS - i * 300}`)));
  } finally {
    server.kill();
    if (db) await new Promise((resolve) => db.close(resolve));
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
