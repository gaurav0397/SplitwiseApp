Build a complete, production-ready Progressive Web App (PWA) called **SplitLocal**—a real-time, offline-capable expense-splitting web app (like Splitwise) designed for a group of friends in India on both iOS (Safari PWA) and Android (Chrome PWA), with zero login screens and instant real-time sync.

### 1. Tech Stack & Dependencies
- **Framework:** React 18 + TypeScript + Vite
- **Routing:** `react-router-dom`
- **Styling & Icons:** Tailwind CSS + `lucide-react` (mobile-first UI, max-width `480px` centered container on desktop)
- **Backend & Real-Time Sync:** Firebase v10+ (`firebase/app`, `firebase/firestore`, `firebase/auth`)
- **PWA & QR Code:** `vite-plugin-pwa`, `qrcode.react`

### 2. Mobile & iOS Safari PWA Requirements
- Configure `vite-plugin-pwa` with a web manifest (`display: "standalone"`, `orientation: "portrait"`, theme color `#10b981`).
- In `index.html`, include iOS PWA meta tags (`apple-mobile-web-app-capable="yes"`, `apple-mobile-web-app-status-bar-style="black-translucent"`, and `viewport` with `maximum-scale=1.0, user-scalable=no`).
- Apply `overscroll-behavior-y: none` in CSS to prevent Safari rubber-band bounce, and `pb-[env(safe-area-inset-bottom)]` on bottom navigation/modals so the iPhone home bar never overlaps interactive buttons.

### 3. Currency & Precision Rules
- All currency is **INR (₹)**.
- Store **all monetary amounts as integer paise** (`100 paise = ₹1`) in Firestore and state calculations to completely avoid floating-point rounding bugs. Format to ₹ (`₹1,250.50` or `₹1,250` when `.00`) only at the UI display layer.

### 4. Firebase & Frictionless Sync Architecture
- Create `src/lib/firebase.ts` reading config from `import.meta.env.VITE_FIREBASE_*` variables.
- Initialize Firestore with persistent offline local cache:
  `initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) })`
- On app boot, automatically sign the user in silently using Firebase Anonymous Auth (`signInAnonymously(auth)`) before attaching Firestore listeners.
- **No user accounts or passwords:**
  - Each group lives at `groups/{groupSlug}` (where `groupSlug` is a readable slug + random 6-char ID, e.g., `goa-trip-x8k2p9`).
  - When a user opens `/g/:groupSlug` for the first time, check `localStorage` for `memberId_{groupSlug}`. If missing, show a non-dismissible **"Who are you in this group?"** modal listing the group's members so they can tap their name (or add themselves if not listed). Save their choice to `localStorage`.
  - Store a list of visited `{ groupSlug, groupName }` in `localStorage` so the Home screen (`/`) displays all groups the user belongs to, plus buttons to **Create New Group** and **Join via Group Link/Code**.
- **Firestore Schema:**
  - `groups/{groupSlug}`: `{ name: string, simplifyDebts: boolean, members: Array<{ id: string, name: string, upiId?: string }>, createdAt: number }`
  - `groups/{groupSlug}/expenses/{expenseId}`: `{ description: string, amountPaise: number, paidById: string, splitType: 'EQUAL' | 'EXACT' | 'PERCENTAGE' | 'SHARES', splits: Array<{ memberId: string, amountPaise: number, rawInput?: number }>, date: number, createdBy: string }`
  - `groups/{groupSlug}/settlements/{settlementId}`: `{ fromId: string, toId: string, amountPaise: number, date: number }`
- Use Firestore `onSnapshot` real-time listeners on the group document, `expenses` subcollection, and `settlements` subcollection so any expense added or settled on one phone updates all other phones in under 1 second.

### 5. Core Math & "Smart Settlement" Engine (`src/lib/ledgerEngine.ts`)
Write a pure, zero-UI TypeScript module with full unit tests (`ledgerEngine.test.ts`):
1. **Split Calculators (all returning `Array<{ memberId: string, amountPaise: number }>` whose sum strictly equals `totalAmountPaise`):**
   - `EQUAL`: Divide `totalAmountPaise` equally among selected participants. Distribute any remainder paise (`totalAmountPaise % count`) by `+1 paisa` each deterministically to the first `N` participants sorted by `memberId`.
   - `EXACT`: Validate that the sum of exact paise equals `totalAmountPaise`.
   - `PERCENTAGE`: Convert percentages to paise; distribute rounding remainder paise to the largest share(s) so the total matches `totalAmountPaise` to the exact paisa.
   - `SHARES`: Calculate proportional paise by `memberShares / totalShares`; distribute remainder paise to the largest share(s).
2. **Balance & Smart Settlement Engine (`calculateGroupBalances`):**
   - Compute each member's net balance in paise:
     `netPaise = totalPaidPaise - totalOwedPaise + settlementsPaidPaise - settlementsReceivedPaise`
   - **When `simplifyDebts === true` (Smart Settlement / Min-Cash-Flow):**
     - Separate members into `debtors` (`netPaise < 0`, stored as positive `owedPaise`) and `creditors` (`netPaise > 0`).
     - Use a greedy max-matching loop: sort `debtors` descending and `creditors` descending; match largest debtor `D` with largest creditor `C` for `transfer = min(D.owedPaise, C.netPaise)`; emit `{ fromId: D.id, toId: C.id, amountPaise: transfer }`; subtract `transfer` from both, drop whichever hits `0`, re-sort, and repeat until empty.
   - **When `simplifyDebts === false` (Pairwise Mode):**
     - Aggregate direct pairwise debts from each expense and subtract direct settlements between each pair `(A, B)`, returning net pairwise edges without third-party routing.

### 6. UI Screens & Features
1. **Home Screen (`/`):**
   - List of saved groups from `localStorage`.
   - **Create Group Modal:** Group name + dynamic list of members (Name + optional UPI ID like `name@okicici`). Generates a unique slug, writes to Firestore, and navigates to `/g/:groupSlug`.
2. **Group Dashboard (`/g/:groupSlug`):**
   - **Header:** Group name, **Share Invite Link** button (uses `navigator.share` or copies URL to clipboard), and **Group Settings** gear (edit members/UPI IDs).
   - **Balances Card:**
     - Prominent **"Smart Settlement (Simplify Debts)"** toggle switch that updates `simplifyDebts` in Firestore live for everyone.
     - Displays the resulting list of transfers (`Amit owes Rahul ₹450`). Highlight rows involving the current user (`You owe...` in rose/red, `...owes you` in emerald/green).
     - Each debt row has a **"Settle Up"** button.
   - **Tabbed Feed (`Expenses` | `Balances Summary`):**
     - `Expenses`: Chronological list showing description, payer, total amount, and current user's personal stake (`You lent ₹300` or `You borrowed ₹150` or `Not involved`). Tapping an expense opens details with **Edit** and **Delete** options.
     - `Balances Summary`: Per-member total paid, total share, and net balance, plus a **"Share Summary on WhatsApp"** button that formats a clean plain-text breakdown.
   - **Floating Action Button (`+ Add Expense`):**
     - Opens a bottom sheet/modal with: Description, Amount (₹), Paid By selector (defaults to current user), Date, and 4 split tabs (**Equal** with member checkboxes, **Exact ₹**, **Percentage %**, **Shares**). Show live validation (e.g., `₹50.00 left to assign`) and disable Save until valid.
3. **Settle Up Modal:**
   - Pre-fills `From`, `To`, and editable `Amount (₹)`.
   - If the recipient has a saved `upiId`:
     - Show **"Pay via UPI App"** button triggering `upi://pay?pa={upiId}&pn={encodeURIComponent(name)}&am={amountInRupees}&cu=INR&tn=SplitLocal`.
     - Show **"Show UPI QR Code"** toggle rendering a scannable QR code (`QRCodeSVG`) of that same UPI URI (essential for iPhone users or scanning from another screen).
   - **"Record Settlement"** button saves the settlement to Firestore immediately.

### 7. Deliverables to Generate
1. Full folder structure and all source files (`package.json`, `vite.config.ts`, `index.html`, `src/lib/firebase.ts`, `src/lib/ledgerEngine.ts`, `src/lib/ledgerEngine.test.ts`, React hooks, and UI components).
2. A `.env.example` file showing the required Firebase keys.
3. A `firestore.rules` file restricting `list` queries on `groups` while allowing authenticated (`signInAnonymously`) reads/writes on known `groupSlug` documents and subcollections.
4. Brief setup instructions in `README.md` covering Firebase Console setup (enabling Anonymous Auth + Firestore) and deploying to Vercel.