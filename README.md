# RippleCore

RippleCore is a full-stack QR-based payment request platform that allows merchants to generate payment QR codes and track payment status in real time. It simplifies digital payments by allowing customers to pay directly by scanning a QR code instead of manually entering payment details.

---

## Problem

Traditional UPI payments require customers to:

- Open a payment application
- Enter the merchant's UPI ID
- Enter the payment amount
- Verify the details before paying

This process is time-consuming and prone to typing errors.

RippleCore solves this problem by generating a QR code containing all the required payment information. Customers simply scan the QR code and complete the payment instantly.

---

##  Features

-  Generate QR codes for payment requests 
-  Real-time payment status tracking
-  Automatic payment verification through Razorpay Webhooks
-  Payment history storage
-  Password-protected transaction dashboard, 50 payments per page
-  Automatic handling of expired and cancelled payment links
-  Clean and responsive interface

---

## Payment Flow

1. Merchant enters the payment amount and payment note.
2. RippleCore generates a QR code.
3. Customer scans the QR code with a phone camera, which opens the Razorpay payment page.
4. Razorpay processes the payment.
5. Payment status is automatically updated.

### Payment Status

**Successful**

Triggered when the following Razorpay webhook is received:

```
payment_link.paid
```

**Failed**

Payment fails when:

- Payment link expires (16 minutes)
- Payment is cancelled

Corresponding webhook events:

```
payment_link.expired
payment_link.cancelled
```

Webhooks can be repeated or arrive out of order. SUCCESS is final, only a PENDING payment can become FAILED, and a late paid event still wins over FAILED. Other events are ignored.

---

## Tech Stack

### Frontend

- React
- CSS

### Backend

- Node.js
- Express.js

### Database

- SQLite

### APIs & Packages

- Razorpay
- QRCode
- Express
- CORS

---

##  Backend Setup

Navigate to the server folder:

```bash
cd server
```

Install dependencies:

```bash
npm install
```

Set these environment variables:

| Variable | Purpose |
|---|---|
| `RAZORPAY_KEY_ID` | Razorpay API key |
| `RAZORPAY_KEY_SECRET` | Razorpay API secret |
| `RAZORPAY_WEBHOOK_SECRET` | Checks that webhooks really come from Razorpay |
| `DASHBOARD_PASSWORD` | Opens the dashboard. Without it the dashboard stays locked |

Start the backend server:

```bash
node server.js
```

---

## Tests and Benchmark

In the server folder:

```bash
npm test
npm run benchmark
```

The benchmark uses a temporary database and made-up payments. Results on 23 December 2026, on one laptop (median of 3 runs):

| Measurement | Before | After |
|---|---|---|
| Paid payments still correct after 4,000 repeated and out-of-order webhooks | 494 of 1,000 | 1,000 of 1,000 |
| Dashboard API time with 100,000 transactions | 226 ms | 0.8 ms |
| Dashboard API response size with 100,000 transactions | 10.6 MB | 6 KB |

"Before" is `server/server.js` at commit `0a4bf14`. The fixes are status rules inside the SQL update, and loading 50 transactions at a time by id instead of the whole table.

---

##  Exposing Localhost using ngrok

Since Razorpay does not send webhooks to localhost, use **ngrok** to expose your local server.

Run:

```bash
ngrok http 4000
```

Copy the generated HTTPS URL and configure it as the webhook URL in the Razorpay Dashboard.

---

## Frontend Setup

Navigate to the frontend folder:

```bash
cd frontend
```

Install dependencies:

```bash
npm install
```

Set `REACT_APP_API_URL` to the backend address, for example `http://localhost:4000`.

Start the frontend:

```bash
npm start
```

---

##  Usage guide

1. Start the backend server.
2. Start the frontend application.
3. Enter the payment amount.
4. Enter a payment note.
5. Click **Generate QR**.
6. Scan the QR code with your phone camera. It opens a Razorpay payment page, so do not scan it from inside a UPI app.
7. Complete the payment. The project runs in Razorpay Test Mode, so choose Netbanking, pick any bank and click **Success**. No real money is used.
8. View the updated payment status in the **Transaction Dashboard**.

---

## Transaction Dashboard

The dashboard stores and displays:

- Payment Amount
- Payment Status
- Payment Notes
- Transaction History

Payment status is automatically updated whenever Razorpay sends a webhook event.

---

## Known Limits

- The live demo uses SQLite on Render's free plan, so new transactions are lost when the service restarts or sleeps.
- The first request after a quiet period can take 50 seconds or more while the server wakes up.

---

## Screenshots

### Home Page

![Home](home.jpeg)

### QR Code

![QR](qr.jpeg)

### Dashboard

![Dashboard](dashboard.jpeg)

---


## Credits

- QRCode Package: https://www.npmjs.com/package/qrcode
- Razorpay Payment Gateway: https://razorpay.com/
- AI Assistance: ChatGPT

---

**Live Demo:** [RippleCore](https://ripple-core-coral.vercel.app)


