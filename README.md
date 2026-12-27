# FinDesk — Full-Stack Invoicing & Payment Tracking Platform

FinDesk is a full-stack invoicing, client management, and payment tracking platform built with the MERN stack, Vite, Material UI v5, and Tailwind CSS. It supports the complete billing lifecycle from document creation and server-side A4 PDF generation to dynamic NPCI UPI QR code payments and automated overdue reminders.

- **Live Demo:** https://fin-desk-rouge.vercel.app

---

## 1. Objectives & Scope

- **Complete Billing Lifecycle:** Create, edit, and track Invoices, Receipts, Estimates, Bills, and Quotations with multi-currency support, VAT/tax calculations, item-level discounts, and partial/full payment recording.
- **Zero-Friction Client Sharing:** Share read-only invoice and receipt links with clients using cryptographically signed `?token=...` URLs—no client login required.
- **Server-Side A4 PDF Generation:** Render crisp, print-ready A4 PDFs in memory using Puppeteer and Alpine Chromium inside Docker.
- **Direct NPCI UPI QR Code Payments:** Automatically generate dynamic `upi://pay` QR codes with the payee UPI ID, business name, invoice number, and exact remaining balance pre-filled.
- **Automated Overdue Reminders & WhatsApp Sharing:** Schedule daily overdue payment reminder emails via `node-cron` + Nodemailer, trigger manual reminders on demand, and share invoice summaries via one-click WhatsApp links.

---

## 2. Technology Stack

### Frontend
- **Core:** `react` (`^18.3.1`), `react-dom` (`^18.3.1`), `vite` (`^5.4.10`), `@vitejs/plugin-react` (`^4.3.3`)
- **UI & Styling:** `@mui/material` (`^5.16.7`), `@mui/icons-material` (`^5.16.7`), `@mui/x-date-pickers` (`^6.20.2`), `@emotion/react` (`^11.13.3`), `@emotion/styled` (`^11.13.3`), Tailwind CSS
- **State & Routing:** `redux` (`^5.0.1`), `react-redux` (`^9.1.2`), `redux-thunk` (`^3.1.0`), `react-router-dom` (`^6.28.0`)
- **Auth, Charts & Utilities:** `@react-oauth/google` (`^0.12.1`), `jwt-decode` (`^4.0.0`), `axios` (`^1.7.7`), `recharts` (`^2.13.3`), `qrcode`, `file-saver` (`^2.0.5`), `date-fns` (`^2.30.0`), `react-dropzone` (`^14.2.3`), `lodash` (`^4.17.21`), `uuid` (`^11.0.3`), `prop-types` (`^15.8.1`)

### Backend
- **Runtime & Framework:** Node.js (ESM), `express` (`^5.3.0`), `cors` (`^2.8.6`), `dotenv` (`^18.0.10`)
- **Database:** `mongoose` (`^9.13.6`) (MongoDB)
- **Authentication & Security:** `jsonwebtoken` (`^9.0.3`), `google-auth-library` (`^11.4.1`), `bcryptjs` (`^3.0.3`), `express-rate-limit` (`^8.7.6`)
- **PDF, Email, QR & Scheduling:** `puppeteer` (`^26.3.0`), `nodemailer` (`^11.3.0`), `qrcode` (`^1.5.4`), `node-cron` (`^4.6.2`), `moment` (`^2.31.0`)

### Media & Infrastructure
- **Containerization:** Docker (`node:22-alpine` with `chromium`, `nss`, `freetype`, `harfbuzz`, `ca-certificates`, `ttf-freefont`)
- **Hosting:** Render (Docker web service for backend), Vercel (Vite SPA for frontend with `frontend/vercel.json` rewrites), MongoDB Atlas (M0)
- **Media Storage:** Cloudinary (unsigned upload preset for business logos)

---

## 3. System Architecture

1. **Dual Authentication & Access Control (`backend/middleware/auth.js`)**
   - `auth` middleware validates `Authorization: Bearer <token>` headers by verifying custom HS256 JWTs (`jsonwebtoken`) first and falling back to Google OAuth 2.0 ID token verification (`google-auth-library` `OAuth2Client.verifyIdToken`).
   - `optionalAuth` populates `req.userId` when a valid Bearer token is present without blocking unauthenticated requests, enabling `GET /invoices/:id` to support both authenticated owners and public `?token=...` share links.

2. **In-Memory A4 PDF Generation (`backend/index.js` & `backend/documents/index.js`)**
   - `/create-pdf` and `/send-pdf` fetch the invoice and business profile directly from MongoDB (never trusting client-supplied invoice totals), build an HTML invoice/receipt document via `backend/documents/index.js`, and render an A4 PDF buffer in memory using Puppeteer (`puppeteer.launch` with `PUPPETEER_EXECUTABLE_PATH` or system Chrome/Edge).
   - Emails sent via `/send-pdf` use a lightweight HTML summary (`backend/documents/email.js`) with the generated PDF attached.

3. **Dynamic NPCI UPI QR Code Engine**
   - Both the backend PDF pipeline (`backend/index.js`) and the frontend (`frontend/src/components/InvoiceDetails/InvoiceDetails.js`) construct standard NPCI UPI payment URIs:
     `upi://pay?pa=<upiId>&pn=<payeeName>&am=<balanceDue>&cu=INR&tn=Invoice%20<invoiceNumber>`
   - QR codes are generated via `qrcode` (`QRCode.toDataURL`) whenever `company.upiId` is configured and `balanceDue > 0`, and are hidden automatically once the invoice is fully paid.
   - On the web view, mobile clients can tap **Pay via UPI App** (`<a href={upiLink}>`) to launch GPay, PhonePe, or Paytm directly. Base64 QR images are embedded in PDFs and web views only—not in email HTML—to keep emails lightweight and Gmail-safe.

4. **Automated Overdue Reminder Job (`backend/jobs/overdueReminders.js`)**
   - Runs daily at `09:00` IST (`0 9 * * *`, `timezone: 'Asia/Kolkata'`) via `node-cron`.
   - Queries unpaid/partial invoices past `dueDate` with `autoReminders !== false`, a non-empty `client.email`, and either no `lastReminderSent` or `lastReminderSent` older than 72 hours.
   - Sends an HTML reminder email with the public invoice link and updates `lastReminderSent` and `reminderCount`.

5. **Security & Sanitization**
   - `backend/utils/escapeHtml.js` provides `escapeHtml` and `sanitizeUrl` (allowing `https://`, `http://`, and `data:image/` for logos) to prevent HTML/XSS injection in generated PDFs and emails.
   - Public share tokens (`32` random bytes, hex-encoded) are compared in constant time using `crypto.timingSafeEqual` in `backend/controllers/invoices.js`, and internal fields (`creator`, `shareToken`, `userId`) are stripped from public responses.
   - Email endpoints (`/send-pdf` and `/invoices/:id/send-reminder`) are protected by `express-rate-limit` (`emailLimiter`: 20 requests per 15-minute window).

---

## 4. Database Models (`backend/models/`)

- **`userModel.js` (`User`)**
  - `name` (`String`, required)
  - `email` (`String`, required, unique)
  - `password` (`String`, required)
  - `resetToken` (`String`)
  - `expireToken` (`Date`)

- **`ProfileModel.js` (`Profile`)**
  - `name` (`String`)
  - `email` (`String`, required, unique)
  - `phoneNumber` (`String`)
  - `businessName` (`String`)
  - `contactAddress` (`String`)
  - `paymentDetails` (`String`)
  - `upiId` (`String`)
  - `logo` (`String`)
  - `website` (`String`)
  - `userId` (`[String]`)

- **`ClientModel.js` (`ClientModel`)** *(timestamps enabled)*
  - `name` (`String`)
  - `email` (`String`)
  - `phone` (`String`)
  - `address` (`String`)
  - `userId` (`[String]`)

- **`InvoiceModel.js` (`InvoiceModel`)** *(timestamps enabled)*
  - `dueDate` (`Date`)
  - `currency` (`String`)
  - `items` (`[{ itemName, unitPrice, quantity, discount }]`)
  - `rates` (`String`)
  - `vat` (`Number`)
  - `total` (`Number`)
  - `subTotal` (`Number`)
  - `notes` (`String`)
  - `status` (`String`)
  - `invoiceNumber` (`String`)
  - `type` (`String`)
  - `creator` (`[String]`)
  - `shareToken` (`String`)
  - `lastReminderSent` (`Date`)
  - `reminderCount` (`Number`, default `0`)
  - `autoReminders` (`Boolean`, default `true`)
  - `totalAmountReceived` (`Number`)
  - `client` (`{ name, email, phone, address }`)
  - `paymentRecords` (`[{ amountPaid, datePaid, paymentMethod, note, paidBy }]`)

---

## 5. REST API Endpoints

### Health
- `GET /` — Returns `SERVER IS RUNNING`

### Auth (`/users`)
- `POST /users/signin` — Email/password login
- `POST /users/signup` — User registration
- `POST /users/forgot` — Request password reset link
- `POST /users/reset` — Reset password using token

### Invoices (`/invoices`)
- `GET /invoices/count` *(auth)* — Get total invoice count for user
- `GET /invoices/:id` *(optionalAuth)* — Fetch invoice (owner or valid `?token=` share link)
- `GET /invoices` *(auth)* — Fetch all invoices for authenticated user
- `POST /invoices/:id/send-reminder` *(auth)* — Manually trigger an overdue payment reminder
- `POST /invoices` *(auth)* — Create a new invoice
- `PATCH /invoices/:id` *(auth)* — Update an invoice or record a payment
- `DELETE /invoices/:id` *(auth)* — Delete an invoice

### Clients (`/clients`)
- `GET /clients` *(auth)* — Paginated client list for authenticated user
- `GET /clients/user` *(auth)* — Fetch all clients for authenticated user
- `GET /clients/:id` *(auth)* — Fetch single client
- `POST /clients` *(auth)* — Create a new client
- `PATCH /clients/:id` *(auth)* — Update a client
- `DELETE /clients/:id` *(auth)* — Delete a client

### Profiles (`/profiles`)
- `GET /profiles/search` *(auth)* — Search profiles for authenticated user
- `GET /profiles/:id` *(auth)* — Fetch profile by ID
- `GET /profiles` *(auth)* — Fetch authenticated user's profile
- `POST /profiles` *(auth)* — Create business profile
- `PATCH /profiles/:id` *(auth)* — Update business profile
- `DELETE /profiles/:id` *(auth)* — Delete business profile

### PDF & Email
- `POST /create-pdf` *(auth)* — Generate and stream A4 PDF (`application/pdf`) for an invoice
- `POST /send-pdf` *(auth, rate-limited)* — Generate A4 PDF and email it to the client

---

## 6. Background Jobs & Automated Flows

- **Daily Overdue Reminders (`node-cron`):** Scheduled at `09:00` IST (`Asia/Kolkata`). Enforces a 72-hour cooldown between automated reminders per invoice and automatically skips paid invoices or invoices with `autoReminders: false`.
- **SHA-256 Password Reset Flow:** `POST /users/forgot` generates a 32-byte random token, stores its `crypto.createHash('sha256')` digest in `resetToken` with a 1-hour `expireToken` (`Date.now() + 3600000`), and emails the raw token link. `POST /users/reset` hashes the submitted token, verifies `expireToken > Date.now()`, hashes the new password with `bcryptjs`, and clears the reset fields.
- **Frontend Session Expiry Guard (`frontend/src/api/index.js`):** An Axios response interceptor catches `401` responses, clears `localStorage.removeItem('profile')`, and redirects to `/login` unless the user is on `/login`, `/forgot`, `/reset/*`, or viewing a public `?token=` invoice link.

---

## 7. Local Development Setup

### Prerequisites
- Node.js `>= 18` (Docker image uses `node:22-alpine`)
- MongoDB (local instance or MongoDB Atlas connection string)
- Google Chrome or Microsoft Edge installed locally (for Puppeteer PDF generation)

### 1. Backend Setup
```bash
cd backend
cp .env.example .env
# Edit .env with your DB_URL, SECRET, FRONTEND_URL, GOOGLE_CLIENT_ID, and SMTP_* values
npm install
npm run dev
```

**Backend `.env.example` variables:**
- `PORT` (default `5000`)
- `DB_URL`
- `SECRET`
- `FRONTEND_URL` (default `http://localhost:5173`)
- `GOOGLE_CLIENT_ID`
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`

### 2. Frontend Setup
```bash
cd frontend
cp .env.example .env
# Edit .env with your VITE_API, VITE_URL, VITE_GOOGLE_CLIENT_ID, and Cloudinary keys
npm install
npm run dev
```

**Frontend `.env.example` variables:**
- `VITE_API` (default `http://localhost:5000`)
- `VITE_URL` (default `http://localhost:5173`)
- `VITE_GOOGLE_CLIENT_ID`
- `VITE_CLOUDINARY_CLOUD_NAME`
- `VITE_CLOUDINARY_UPLOAD_PRESET`

---

## 8. Production Build

### Frontend (Vite)
```bash
cd frontend
npm install
npm run build
```

### Backend (Docker)
```bash
cd backend
docker build -t findesk-backend .
```

---

## 9. Deployment (Free-Tier Compatible)

1. **Database — MongoDB Atlas (M0 Free Tier):**
   - Create an M0 cluster, configure a database user, allow network access (`0.0.0.0/0` for Render), and copy the connection string into `DB_URL`.
2. **Backend — Render (Docker Runtime):**
   - Create a Web Service pointing to the repository with Root Directory `backend` and Environment `Docker` (uses `backend/Dockerfile`, which installs Alpine Chromium and sets `PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser`).
   - Set all backend environment variables (`DB_URL`, `SECRET`, `FRONTEND_URL`, `GOOGLE_CLIENT_ID`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`).
3. **Frontend — Vercel:**
   - Import the repository with Root Directory `frontend`. `frontend/vercel.json` handles SPA client-side routing via rewrites (`/(.*) -> /index.html`).
   - Set `VITE_API`, `VITE_URL`, `VITE_GOOGLE_CLIENT_ID`, `VITE_CLOUDINARY_CLOUD_NAME`, and `VITE_CLOUDINARY_UPLOAD_PRESET`.
4. **Google Cloud Console OAuth:**
   - Add both `http://localhost:5173` and your production Vercel URL (`https://fin-desk-rouge.vercel.app`) to **Authorized JavaScript origins** in your OAuth 2.0 Client ID settings.

---

## 10. Known Limitations & Security Notes

- **Render Free-Tier Sleep vs. `node-cron`:** Render free-tier web services spin down after inactivity, which pauses in-process `node-cron` jobs. Configure an external uptime monitor (e.g., cron-job.org or UptimeRobot) to ping `GET /` on a schedule if automated 09:00 IST reminders must run reliably on free-tier hosting.
- **Manual Reconciliation for Direct UPI QR Payments:** Level 1 UPI QR codes (`upi://pay`) initiate peer-to-peer/merchant UPI app transfers directly without a payment gateway webhook; payments received via QR must be recorded manually in FinDesk via **Record Payment**.
- **SMTP Port `587` vs. `465`:** `backend/index.js` and `backend/jobs/overdueReminders.js` configure Nodemailer with `port: Number(process.env.SMTP_PORT) || 587`. Some cloud hosts block outbound port `25` or require TLS on `587` / `465` depending on your SMTP provider.
- **HTML & URL Sanitization:** All user-supplied fields rendered into PDFs and emails are escaped via `escapeHtml`, and logo URLs are validated via `sanitizeUrl` (`https://`, `http://`, or `data:image/`).

---

## Author

**Achint Choudhary**
- GitHub: https://github.com/AchintChoudhary
- LinkedIn: https://www.linkedin.com/in/achint-choudhary-6228542b7
