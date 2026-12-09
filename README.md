# SplitLocal

A real-time, offline-capable Progressive Web App (PWA) for splitting group expenses in INR (₹) across iOS Safari and Android Chrome—with zero login screens, integer-paise precision, Smart Settlement (min-cash-flow), and instant UPI deep links & QR codes.

## Features

- **Zero-Login Frictionless Sync:** Silent Firebase Anonymous Auth + shareable `/g/:groupSlug` links + local `"Who are you in this group?"` identity selection.
- **Integer Paise Precision:** All monetary math runs in integer paise (`100 paise = ₹1`) to eliminate floating-point rounding drift.
- **Smart Settlement & Pairwise Mode:** Live-synced toggle between greedy min-cash-flow debt simplification and direct pairwise balances.
- **4 Split Methods:** Equal (checkboxes), Exact ₹, Percentage %, and Shares, with deterministic remainder distribution and live validation.
- **UPI Deep Link & QR Code:** One-tap `upi://pay` launch on Android/iOS or scannable QR code for GPay, PhonePe, and Paytm.
- **Offline-First PWA:** Persistent Firestore IndexedDB cache (`persistentLocalCache`) and Workbox service worker (`vite-plugin-pwa`).

---

## Local Development

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` and fill in your Firebase Web App credentials:
   ```bash
   cp .env.example .env
   ```
3. Run unit tests (Vitest) and coverage:
   ```bash
   npm test
   npm run test:coverage
   ```
4. Run two-phone real-time sync E2E tests (requires Chromium + `.env` Firebase config):
   ```bash
   npx playwright install chromium
   npm run test:e2e
   ```
5. Start the dev server:
   ```bash
   npm run dev
   ```

---

## Firebase Console Setup

1. Create a project in the [Firebase Console](https://console.firebase.google.com/).
2. **Enable Anonymous Authentication:**
   - Go to **Build → Authentication → Sign-in method**.
   - Enable **Anonymous** and save.
3. **Create Cloud Firestore:**
   - Go to **Build → Firestore Database → Create database**.
   - Choose a region (e.g. `asia-south1` for Mumbai) and start in production mode.
4. **Publish Security Rules:**
   - Open **Firestore Database → Rules** and paste the contents of `firestore.rules` (or deploy via `firebase deploy --only firestore:rules`).
   - These rules allow authenticated (`signInAnonymously`) access to known `groups/{groupSlug}` documents and their `expenses` / `settlements` subcollections while blocking `list` queries on `groups`.
5. **Register Web App & Web Push (Optional for Push Alerts):**
   - Go to **Project Settings → Your apps → Add app (Web)** and copy the `firebaseConfig` values into `.env`.
   - Under **Project Settings → Cloud Messaging → Web configuration**, generate a **Web Push certificate** key pair and set `VITE_FIREBASE_VAPID_KEY` in `.env` / Vercel.
   - Under **Project Settings → Service accounts**, generate a private key JSON and add `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY` to Vercel Environment Variables so `/api/notify` can send push notifications.

---

## Deploying to Vercel

1. Push this repository to GitHub/GitLab/Bitbucket (or run `npx vercel` directly).
2. Import the project in [Vercel](https://vercel.com/).
3. Framework Preset: **Vite** (Build Command: `npm run build`, Output Directory: `dist`).
4. Add all `VITE_FIREBASE_*` environment variables from `.env.example` under **Project Settings → Environment Variables**.
5. Deploy! `vercel.json` is already configured to rewrite `/g/:groupSlug` routes to `/index.html`.
6. **Add to Home Screen:**
   - **iOS Safari:** Tap **Share → Add to Home Screen** for standalone full-screen mode.
   - **Android Chrome:** Tap **Install App** from the browser menu/banner.
