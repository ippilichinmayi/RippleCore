const sqlite3 = require("sqlite3");

// Small promise wrapper, so the routes can use await and see every database error.
async function openDatabase(file) {
  const db = await new Promise((resolve, reject) => {
    const conn = new sqlite3.Database(file, (err) => (err ? reject(err) : resolve(conn)));
  });

  const run = (sql, params = []) =>
    new Promise((resolve, reject) => {
      db.run(sql, params, function (err) {
        if (err) reject(err);
        else resolve(this.changes);
      });
    });

  const all = (sql, params = []) =>
    new Promise((resolve, reject) => {
      db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
    });

  const close = () =>
    new Promise((resolve, reject) => db.close((err) => (err ? reject(err) : resolve())));

  await run(`
    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_link_id TEXT,
      amount INTEGER,
      status TEXT DEFAULT 'PENDING',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Databases made by older versions have no note column.
  const columns = await all("PRAGMA table_info(transactions)");
  if (!columns.some((column) => column.name === "note")) {
    await run("ALTER TABLE transactions ADD COLUMN note TEXT DEFAULT ''");
  }

  // Webhooks look payments up by link id. Without an index that scans the whole table.
  await run(
    "CREATE INDEX IF NOT EXISTS idx_transactions_link ON transactions(payment_link_id)"
  );

  return { run, all, close };
}

module.exports = { openDatabase };
