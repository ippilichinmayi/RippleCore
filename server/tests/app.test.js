const { test, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const { createApp } = require("../app");
const { openDatabase } = require("../db");

const SECRET = "test-webhook-secret";
const PASSWORD = "test-dashboard-password";
let db, server, url, created;

beforeEach(async () => {
  created = [];
  db = await openDatabase(":memory:");
  const razorpay = {
    paymentLink: {
      create: async (options) => {
        created.push(options);
        return { id: `plink_${created.length}`, short_url: "https://example.com/pay" };
      },
    },
  };
  const app = createApp({ db, razorpay, webhookSecret: SECRET, dashboardPassword: PASSWORD });
  await new Promise((resolve) => (server = app.listen(0, "127.0.0.1", resolve)));
  url = `http://127.0.0.1:${server.address().port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await db.close();
});

const pay = (body) =>
  fetch(`${url}/api/create-payment`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

function webhook(event, id, secret = SECRET) {
  const body = JSON.stringify({ event, payload: { payment_link: { entity: { id } } } });
  const signature = crypto.createHmac("sha256", secret).update(body).digest("hex");
  return fetch(`${url}/api/webhook/razorpay`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-razorpay-signature": signature },
    body,
  });
}

const list = (query = "", password = PASSWORD) =>
  fetch(`${url}/api/transactions${query}`, { headers: { Authorization: `Bearer ${password}` } });

const statusOf = async (id) =>
  (await db.all("SELECT status FROM transactions WHERE payment_link_id=?", [id]))[0].status;

test("creates a payment and stores the amount and note", async () => {
  const res = await pay({ amount: "19.99", note: "Lunch" });
  assert.strictEqual(res.status, 200);
  assert.match((await res.json()).qrImage, /^data:image\/png/);
  assert.strictEqual(created[0].amount, 1999); // whole paise, no floating point error
  const [row] = (await (await list()).json()).transactions;
  assert.deepStrictEqual([row.amount, row.note, row.status], [19.99, "Lunch", "PENDING"]);
});

test("rejects invalid amounts", async () => {
  for (const amount of ["", "abc", 0, -5, null, 1e300]) {
    assert.strictEqual((await pay({ amount })).status, 400);
  }
  assert.strictEqual(created.length, 0);
});

test("rejects forged and unsigned webhooks", async () => {
  await pay({ amount: 10 });
  assert.strictEqual((await webhook("payment_link.paid", "plink_1", "wrong")).status, 400);
  const unsigned = await fetch(`${url}/api/webhook/razorpay`, { method: "POST" });
  assert.strictEqual(unsigned.status, 400);
  assert.strictEqual(await statusOf("plink_1"), "PENDING");
});

test("a paid payment stays paid after late or repeated events", async () => {
  await pay({ amount: 10 });
  for (const event of ["paid", "paid", "expired", "cancelled", "partially_paid"]) {
    assert.strictEqual((await webhook(`payment_link.${event}`, "plink_1")).status, 200);
    assert.strictEqual(await statusOf("plink_1"), "SUCCESS");
  }
});

test("a paid event wins even if it arrives after expired", async () => {
  await pay({ amount: 10 });
  await webhook("payment_link.expired", "plink_1");
  assert.strictEqual(await statusOf("plink_1"), "FAILED");
  await webhook("payment_link.paid", "plink_1");
  assert.strictEqual(await statusOf("plink_1"), "SUCCESS");
});

test("unknown events do not change a pending payment", async () => {
  await pay({ amount: 10 });
  assert.strictEqual((await webhook("payment_link.partially_paid", "plink_1")).status, 200);
  assert.strictEqual(await statusOf("plink_1"), "PENDING");
});

test("a webhook is not acknowledged when the database fails", async (t) => {
  t.mock.method(console, "error", () => {});
  t.mock.method(db, "run", async () => {
    throw new Error("disk full");
  });
  assert.strictEqual((await webhook("payment_link.paid", "plink_1")).status, 500);
});

test("transactions need the dashboard password", async () => {
  assert.strictEqual((await fetch(`${url}/api/transactions`)).status, 401);
  assert.strictEqual((await list("", "wrong")).status, 401);
  assert.strictEqual((await list()).status, 200);
});

test("pages cover every transaction once, newest first", async () => {
  for (let i = 0; i < 7; i++) await pay({ amount: 10 });
  const ids = [];
  let cursor = null;
  do {
    const page = await (await list(`?limit=3${cursor ? `&before=${cursor}` : ""}`)).json();
    ids.push(...page.transactions.map((tx) => tx.id));
    cursor = page.nextCursor;
  } while (cursor);
  assert.deepStrictEqual(ids, [7, 6, 5, 4, 3, 2, 1]);
});
