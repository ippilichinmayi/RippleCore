const Razorpay = require("razorpay");
const { createApp } = require("./app");
const { openDatabase } = require("./db");

const PORT = process.env.PORT || 4000;

async function start() {
  if (!process.env.RAZORPAY_WEBHOOK_SECRET) {
    throw new Error("RAZORPAY_WEBHOOK_SECRET is not set");
  }
  if (!process.env.DASHBOARD_PASSWORD) {
    console.warn("DASHBOARD_PASSWORD is not set, so the dashboard stays locked");
  }

  const app = createApp({
    db: await openDatabase("database.db"),
    razorpay: new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET,
    }),
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET,
    dashboardPassword: process.env.DASHBOARD_PASSWORD,
  });

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
  });
}

start().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
