const express = require("express");
const crypto = require("crypto");
const QRCode = require("qrcode");
const cors = require("cors");

const PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;
const LINK_LIFETIME_SECONDS = 60 * 16;

// Compare two secrets without leaking, through timing, how many characters matched.
function safeEqual(a, b) {
  const hash = (value) => crypto.createHash("sha256").update(String(value)).digest();
  return crypto.timingSafeEqual(hash(a), hash(b));
}

function createApp({ db, razorpay, webhookSecret, dashboardPassword }) {
  const app = express();
  app.use(cors());
  app.use(
    express.json({
      verify: (req, res, buf) => {
        req.rawBody = buf; // the signature is calculated over the exact bytes received
      },
    })
  );

  function requirePassword(req, res, next) {
    if (!dashboardPassword) {
      return res.status(503).json({ error: "DASHBOARD_PASSWORD is not set on the server" });
    }
    const sent = (req.headers.authorization || "").replace(/^Bearer /, "");
    if (!safeEqual(sent, dashboardPassword)) {
      return res.status(401).json({ error: "Wrong password" });
    }
    next();
  }

  app.post("/api/create-payment", async (req, res) => {
    const { amount, note } = req.body || {};
    const paise = Math.round(Number(amount) * 100);
    if (!Number.isSafeInteger(paise) || paise < 100) {
      return res.status(400).json({ error: "Amount must be at least 1 rupee" });
    }
    const text = String(note || "").slice(0, 200);

    try {
      const paymentLink = await razorpay.paymentLink.create({
        amount: paise,
        currency: "INR",
        description: text || "General Payment",
        notify: { sms: false, email: false },
        callback_method: "get",
        expire_by: Math.floor(Date.now() / 1000) + LINK_LIFETIME_SECONDS,
      });

      // Save before showing the QR code, so a webhook always finds its transaction.
      await db.run(
        "INSERT INTO transactions (payment_link_id, amount, note) VALUES (?, ?, ?)",
        [paymentLink.id, paise / 100, text]
      );

      const qrImage = await QRCode.toDataURL(paymentLink.short_url);
      res.json({ qrImage, paymentLink: paymentLink.short_url });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: "Payment link creation failed" });
    }
  });

  app.post("/api/webhook/razorpay", async (req, res) => {
    const expected = crypto
      .createHmac("sha256", webhookSecret)
      .update(req.rawBody || "")
      .digest("hex");
    if (!safeEqual(req.headers["x-razorpay-signature"], expected)) {
      return res.status(400).send("Invalid signature");
    }

    const linkId = req.body?.payload?.payment_link?.entity?.id;

    // Webhooks can be repeated or arrive out of order, so the rule lives in the WHERE clause:
    // SUCCESS is final, and only a PENDING payment can become FAILED.
    if (linkId && req.body.event === "payment_link.paid") {
      await db.run(
        "UPDATE transactions SET status='SUCCESS' WHERE payment_link_id=? AND status<>'SUCCESS'",
        [linkId]
      );
    } else if (
      linkId &&
      ["payment_link.cancelled", "payment_link.expired"].includes(req.body.event)
    ) {
      await db.run(
        "UPDATE transactions SET status='FAILED' WHERE payment_link_id=? AND status='PENDING'",
        [linkId]
      );
    }

    // Reached only after the update is saved. A database error returns 500 instead.
    res.json({ status: "ok" });
  });

  // Newest first. Pass the returned nextCursor as ?before= to get the next, older page.
  app.get("/api/transactions", requirePassword, async (req, res) => {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || PAGE_SIZE, 1), MAX_PAGE_SIZE);
    const before = parseInt(req.query.before, 10) || Number.MAX_SAFE_INTEGER;

    const rows = await db.all(
      "SELECT * FROM transactions WHERE id < ? ORDER BY id DESC LIMIT ?",
      [before, limit + 1] // one extra row shows whether an older page exists
    );
    const transactions = rows.slice(0, limit);
    res.json({
      transactions,
      nextCursor: rows.length > limit ? transactions[limit - 1].id : null,
    });
  });

  app.use((err, req, res, next) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? "Server error" : "Bad request" });
  });

  return app;
}

module.exports = { createApp };
