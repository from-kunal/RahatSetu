# 03 · Code walkthrough — how it was written and how to extend it

A guided tour for teammates. Read [02-architecture.md](02-architecture.md) first if you haven't — this file assumes you know the big picture and explains **what each file does, why it is written that way, and where to change things**.

---

## 1. Backend (`backend/`)

### `server.js` — the composition root

- Loads `.env` with `dotenv` **first** (everything below reads `process.env`).
- Builds the Express app: `cors` (origin allow-list from `CLIENT_URL` plus the Vite dev origins), `express.json({ limit: '1mb' })`, `morgan('dev')` request logging, `GET /api/health`.
- Mounts the seven routers under `/api/...`.
- 404 handler for unknown routes and a central error handler (malformed JSON etc.).
- Creates the HTTP server, attaches Socket.io (`initSocket`), and only starts listening when run directly (`require.main === module`). `{ app, server, start }` are exported so `smoke-test.js` can boot the real server against a test database without spawning a process.
- `PORT` defaults to 5001.

**Why this shape:** routes stay thin and testable; the server object is reusable; starting the server is one async `start()` call.

### `src/config/db.js`

`connectDB(uri = process.env.MONGO_URI)` — a 6-line wrapper around `mongoose.connect` that fails loudly if `MONGO_URI` is missing.

### `src/socket.js` — realtime + PII redaction

- `initSocket(httpServer, clientUrl)` creates the Socket.io server with CORS.
- **Handshake middleware** (`io.use`) reads `handshake.auth.token`, verifies it with the same `JWT_SECRET`, and stores `role` on `socket.data`. Invalid/absent token is not an error — it just means "public".
- On connection: `wardAdmin` joins room `admins`; everyone else joins `public`.
- `emit(event, payload)`:
  - `new-need` / `need-updated` → full payload to `admins`, `redact(payload)` to `public` (removes `reporterName`, `phone`).
  - anything else (`stock-updated`) → `io.emit` to everyone (no PII in stock).
- `emit` is a no-op when `io` is null, so route code never has to check.

**Why:** the dashboard needs the household's name and phone to coordinate; the transparency page and volunteers only need "something changed, re-fetch". Room-scoped emission gives both without trusting clients.

### `src/middleware/auth.js`

- `signToken(user)` → `jwt.sign({ id, role }, JWT_SECRET, { expiresIn: '7d' })`.
- `protect` — reads `Authorization: Bearer <token>`, verifies, reloads the user **from the DB** (minus password) into `req.user`. Reloading means a deleted user or changed role takes effect immediately, not after token expiry.
- `authorize(...roles)` — 403 unless `req.user.role` is in the list.
- `JWT_SECRET` is read once at module load with a fallback default so the demo never crashes if `.env` is missing.

### Models (`src/models/`)

Each model is small and declarative. Things worth knowing:

- **`User.js`** — `pre('save')` hashes the password only when modified (so updating a name doesn't re-hash). `password` has `select: false`. `matchPassword` and `toPublic` are instance methods. Seed and register both go through `User.create` so hashing always happens.
- **`Need.js`** — enums for `needType` and `vulnerable` act as a first line of validation; `needType` has a custom validator requiring at least one element. `Need.computeUrgency(...)` is a **static** pure function (line 38): the triage rule lives here and only here. `Need.NEED_TYPES` and `Need.VULNERABLE` are exposed for route validation. Composite index `{ houseId, status }` for the duplicate lookup.
- **`Stock.js`** — unique `{ item, warehouse }` index so "add stock" can safely be an upsert-style increment.
- **`Distribution.js`** — links a `Need` and a `User` (volunteer); holds `item`, `qty`, `otp` (default `'1234'`), `status`, `photoUrl`, `deliveredAt`.
- **`Shelter.js`**, **`Alert.js`** — plain data holders.

### Routes and controllers (`src/routes/`, `src/controllers/`)

Routes export Express routers and declare endpoint paths, HTTP methods, and authentication/role middleware. They bind each endpoint to a named handler from the matching controller. Controllers own request validation, database operations, side effects (such as Socket.IO events and email), and JSON responses.

| Route module | Controller | Domain |
| --- | --- | --- |
| `routes/auth.js` | `controllers/auth.controller.js` | Registration, verification, login, volunteers, and initial-admin setup |
| `routes/needs.js` | `controllers/needs.controller.js` | Public need intake, need listing, and status changes |
| `routes/distributions.js` | `controllers/distributions.controller.js` | Assignments, volunteer tasks, and delivery completion |
| `routes/stocks.js` | `controllers/stocks.controller.js` | Stock listing, receipt, and quantity adjustments |
| `routes/dashboard.js` | `controllers/dashboard.controller.js` | Dashboard summary and archive operations |
| `routes/shelters.js` | `controllers/shelters.controller.js` | Public shelter listing and admin shelter creation |
| `routes/public.js` | `controllers/public.controller.js` | Transparency, public alerts, and house-ID lookup |

For example, `routes/distributions.js` keeps the endpoint and access policy readable, while `controllers/distributions.controller.js` implements the assignment or delivery workflow. When adding an endpoint, put its handler in the appropriate controller and wire it from the router; keep business logic out of route declarations.

### Utilities (`src/utils/`)

- **`houseId.js`** — `nextHouseId()` scans existing `TIK-\d+` house IDs, finds the numeric max, returns `TIK-${max+1}` zero-padded to 3 digits. Not race-safe under concurrent writes (acceptable for a ward; a `Counter` collection is the production fix).
- **`items.js`** — `NEED_TO_STOCK_ITEM` map, `DEFAULT_QTY` suggestions, `normalizeItem()`. One place that knows "water is stored as water_jar".
- **`seed.js`** — see [02-architecture.md §8](02-architecture.md#8-the-seed-story-why-the-numbers-look-the-way-they-do). Highlights: deterministic PRNG (same map every time), users created one-by-one via `User.create` so the password hook runs, `insertMany` for needs/distributions, `Need.computeUrgency` reused for urgency. The `openSpecs` array (line 198) is the 15 open households — the first four are the SOS cases; the rest are crafted to be low/medium so `priorityCount` stays 4.
- **`smoke-test.js`** — boots an in-memory MongoDB (`mongodb-memory-server`), runs `seed.js` as a child process against it, starts the real server in-process on port 5055, connects sockets (anonymous + admin), and exercises the demo flow, one-time initial-admin bootstrap, production demo-login rejection, and privacy/authorization rules. `npm test` runs it. It is dev-only; nothing in the app imports it.

---

## 2. Frontend (`frontend/`)

### Entry and shell

- **`main.jsx`** — mounts `<Provider store={store}><App /></Provider>` inside `StrictMode`; imports Leaflet CSS and `styles.css`; registers `public/sw.js` **only in production builds**.
- **`App.jsx`** — `BrowserRouter` + `Shell`:
  - calls `useOfflineQueue()` once (global online/offline handling),
  - renders `Navbar`, then a network banner (offline / syncing / waiting),
  - defines routes. `Protected({ roles, children })` redirects to `/login` (remembering `from`) when there is no token, and to `/` when the role doesn't match.
  - `ScrollToTop` resets scroll on navigation.
- **`styles.css`** — the whole design system: CSS variables, buttons, pills, cards, bars, page-specific blocks, responsive breakpoints (1024 / 860 / 640 px), reduced-motion support. No framework.

### Services

- **`services/api.js`** — axios instance with `baseURL = VITE_API_URL`, 12 s timeout. Request interceptor adds `Authorization: Bearer <token>` from `localStorage`. Response interceptor clears a stale token on 401 (except for the login call itself). Also exports `apiError(err, fallback)` to turn axios errors into readable strings.
- **`services/socket.js`** — creates the shared `socket` with `auth: (cb) => cb({ token: localStorage.getItem('token') || '' })` (a **function**, so every reconnect picks up the current token) and exports `reconnectSocket()` which disconnects + reconnects. Called from `authSlice` on login and logout so an admin socket moves into the `admins` room.

### Redux store (`store/`)

`store.js` combines six reducers. The slices:

- **`authSlice.js`** — `login` thunk → `POST /auth/login`; on success stores token + user in state **and** `localStorage`, then calls `reconnectSocket()`. `logout` clears both and reconnects as anonymous.
- **`needsSlice.js`** — the offline-aware core:
  - `fetchNeeds(params)` → `GET /needs`.
  - `createNeed(payload)` (line 31): if `!navigator.onLine` → `dispatch(addToQueue(payload))` and resolve `{ offline: true }`. Otherwise POST; a **network error** (`!err.response`) also queues and resolves offline; a **4xx** rejects with the server message (real validation error). This "queue on any network failure" is what makes flaky 3G safe.
  - `updateStatus`, reducers `prependNeed` (dedupes by `_id`) and `applyNeedUpdated`.
  - `extraReducers` listen to `assignNeed.fulfilled` and `deliverTask.fulfilled` from the distribution slice to flip the matching need's status in the list — so the dashboard updates even before the socket event arrives (and still works if the socket is down).
- **`offlineSlice.js`** — queue lives in `localStorage['rahat_offline_queue']`; `addToQueue` stamps a `localId` + `queuedAt`; `syncQueue` (line 30) loops through the queue sequentially: 2xx → remove, 4xx → drop (permanent bad payload), network/5xx → keep and count as failed. Guards against concurrent runs via `syncing` and does nothing when offline. `lastSync` records the result.
- **`distributionSlice.js`** — `assignNeed` (line 5), `deliverTask` (line 15), `fetchMyTasks`; `deliverTask.fulfilled` replaces the task in `mine`.
- **`stockSlice.js`** — `fetchStocks`, `addStock`, `applyStockUpdated`.
- **`shelterSlice.js`** — `fetchShelters`, `addShelter`.

**Why slices mirror the domain:** every screen reads only what it needs; every server interaction is a named thunk that can be tested or reused; socket handlers are one-line dispatches into the same reducers the HTTP responses use.

### Hooks and i18n

- **`hooks/useOfflineQueue.js`** — on mount tries `syncQueue()`; listens for `online` (sets state, dispatches `syncQueue`) and `offline`. Returns `{ queue, syncing, isOnline }` used by `App.jsx` for the banner. Because it's mounted at the shell level, the queue drains no matter which page is open.
- **`i18n/translations.js`** — `labels.ne / labels.tharu / labels.doteli` with identical keys (every key in `ne` exists in the other two), `LANGS`, `ITEM_NAMES`, `VULNERABLE_NAMES`, `TOLE_SUGGESTIONS`, `NEED_TO_STOCK` (need type → godown item + default qty/unit, used by the Assign panel). The Report page reads `labels[lang][key]`; English captions come from a small `EN` map inside `ReportPage.jsx`.

### Components

- **`Navbar.jsx`** — brand mark, role-aware links (Dashboard only for wardAdmin, My Tasks only for volunteer), queued-report badge, user chip, logout (clears auth + needs + distributions state).
- **`MapView.jsx`** — React-Leaflet `MapContainer` centered on `[28.5245, 81.1012]` (Tikapur), OSM tiles. Shelters are blue circle markers; needs are circle markers colored by status (`pending #dc2626`, `assigned #d97706`, `delivered #16a34a`), larger when pending + high urgency. Popups show house ID, needs, status/urgency, tole, ward, family, vulnerability. Needs without GPS get `fallbackCoords(houseId)` — a deterministic offset inside Tikapur derived from a hash of the house ID — so **every** report is visible on the map. Legend overlay at bottom-left. `isolation: isolate` on the wrapper keeps Leaflet's z-indexes from covering the sticky navbar.
- **`NeedCard.jsx`** — one request card: house ID, SOS/HIGH badges, status pill, duplicate warning, need chips, meta line (ward, tole, family, woman-headed, vulnerable tags), contact (name + `tel:` link), relative time. For `pending` needs it opens an inline **Assign panel**: volunteer `<select>` (defaults to the first volunteer once loaded), item `<select>` (defaults to the mapped godown item), qty input (defaults to the suggested quantity) → `onAssign({ needId, volunteerId, item, qty })`.
- **`StockCard.jsx`** — item label, quantity + unit, a bar relative to a reference level per item, and a red "Low stock" state below 20%.

### Pages

- **`HomePage.jsx`** — fetches `/public/transparency`, `/public/alerts`, `/shelters` on mount and every 15 s. Renders: red DHM alert banner, hero (title, `राहत सेतु`, "No Duplication. No One Left.", three CTAs), a "Live situation" panel (served count, bar, per-ward mini bars), four stat cards, the 4-step "How RahatSetu works" explainer (great for judges), shelter cards with occupancy, footer. If the backend is down it shows a gentle warning instead of breaking.
- **`ReportPage.jsx`** — the demo centrepiece. Local state: `lang`, `houseId` (from `/public/next-house-id`), `form` (name, phone, ward, tole, familySize, womanHeaded, vulnerable[], needType[], isSOS), `coords` + `gpsState`, `result`, `error`, `isOnline`. Key functions:
  - `toggleNeed` / `toggleVuln` — multi-select chips.
  - `getGps()` (line 100) — `navigator.geolocation.getCurrentPosition` with 8 s timeout; failure shows "GPS भएन - टोलको नाम लेख्नुहोस्" and the report still works without coordinates.
  - `handleSubmit` (line 116) — validates name/phone/at-least-one-need, builds the payload, dispatches `createNeed`. Offline result → amber "Saved" card with a locally estimated priority (`estimateUrgency` mirrors the server rule for display only); online result → green "Registered" card with the server's `houseId`, `urgency` and `isPotentialDuplicate`. The form resets and the next house ID is fetched.
  - When `result` is set the form is replaced by the result card with a "Report another" button — clean for a phone screen and for the demo.
- **`DashboardPage.jsx`** — admin control room.
  - State: `summary` (from `/dashboard/summary`), `volunteers`, `filters {ward, status}`, `toast`, `assigningId`, `live` (socket connected). Needs/stocks/shelters come from Redux.
  - `playBeep()` (line 14) — Web Audio API, two sine tones (880 Hz then 1175 Hz), wrapped in try/catch because browsers may block audio until a user gesture.
  - Socket effect — on `new-need`: beep, `prependNeed`, toast, `fetchSummary`; on `need-updated`: `applyNeedUpdated` + `fetchSummary`; on `stock-updated`: `applyStockUpdated` + `fetchSummary`. Also tracks `connect`/`disconnect` for the "Live socket connected" pill. All listeners are removed on unmount.
  - `handleAssign(payload)` — dispatches `assignNeed`, shows a success/error toast, returns `true/false` to the card (which closes the panel on success).
  - `visibleNeeds` — client-side filter guard so a socket-prepended need only shows if it matches the active ward/status filter.
  - Layout: summary cards + progress bar → godown stock cards → two columns: sticky map + shelter occupancy panel on the left, filtered request list with `NeedCard`s on the right.
- **`VolunteerPage.jsx`** — volunteer tasks. Loads `/distributions/mine`; re-fetches on socket `need-updated` so new assignments appear without refresh. Two tabs (Active / Completed). Each card: house ID, HIGH/SOS badges, "Deliver 25 kg Rice", a generated priority line (`PRIORITY: SOS + Woman-headed + Elderly`), ward/tole/family/needs, tap-to-call contact, **Open Map** (Google Maps link using lat/lng, or tole + ward + Tikapur when no GPS), and the delivery form (OTP input, photo URL, **Mark Delivered**). `handleDeliver` (line 70) dispatches `deliverTask`; on success shows a toast and switches to the Completed tab; on error (wrong OTP, not yours) shows the server message under the card.
- **`TransparencyPage.jsx`** — public ledger. Loads `/public/transparency`, re-fetches on socket `need-updated`/`new-need` and every 20 s. Shows: totals cards, per-ward progress bars, two stock panels ("Stock used (delivered)" vs "Remaining in Tikapur Godam"), and the household ledger table with search-by-house-ID, ward filter and status filter. Footer states that names/phones/locations are never published.
- **`LoginPage.jsx`** — three one-tap demo cards (Ward Admin, Ram, Sita). Clicking a card fills the fields and logs in immediately; manual form below. Redirects by role: admin → `/dashboard`, volunteer → `/volunteer`. Already-logged-in users are redirected automatically.

---

## 3. How to make common changes

| I want to… | Do this |
| --- | --- |
| Change the triage rule | Edit `Need.computeUrgency` in `backend/src/models/Need.js:38` (and, for the offline preview only, `estimateUrgency` in `frontend/src/pages/ReportPage.jsx`). Nothing else hard-codes urgency. |
| Add a new need type (e.g. `blanket`) | Add it to `NEED_TYPES` in `models/Need.js`; map it in `backend/src/utils/items.js`; update the stock model and matching controller validation; add a label in `i18n/translations.js` (`labels.ne/tharu/doteli`, `ITEM_NAMES`, `NEED_TO_STOCK`); add it to `NEED_OPTIONS` in `ReportPage.jsx` and `STOCK_ITEMS` in `NeedCard.jsx`. |
| Change distribution behavior | Update the matching handler in `backend/src/controllers/distributions.controller.js`; keep endpoint paths and middleware in `backend/src/routes/distributions.js`. |
| Add another ward (e.g. Ward 8) | Backend already accepts any ward number. Add `8` to `WARDS` in `ReportPage.jsx`, add options in the dashboard/transparency filters, and extend `seed.js`. |
| Add a language | Add a `labels.xx` block with the same keys, add it to `LANGS`, add an `xx` column to `EN` if needed. |
| Change the map centre / zoom | `TIKAPUR_CENTER` and `zoom` in `components/MapView.jsx`. |
| Add an API endpoint | Add a controller handler in `backend/src/controllers/`, wire it from a router in `backend/src/routes/`, mount the router in `server.js`, then add a thunk + slice field in `frontend/src/store/slices/` if the UI needs it. |
| Reset demo data | `cd backend && npm run seed` (backend can keep running; just refresh the browser). |
| Run the automated checks | `cd backend && npm test` (needs no local MongoDB — it starts an in-memory one). |

---

## 4. Coding conventions used

- **Backend:** CommonJS (`require`), one router and controller per resource. Routes define paths and middleware; controllers handle requests, persistence, side effects, and JSON responses. No business logic in the frontend that the server doesn't also enforce.
- **Frontend:** function components + hooks only; server state in Redux thunks; component-local state for form input, filters, toasts; socket listeners always paired with `socket.off` in the effect cleanup; no `any`-style defensive coding around things the server guarantees, but graceful fallbacks for network failure.
- **Naming:** `needType` values are English tokens (`rice`, `water`, …) in the DB and API; every human-facing label goes through `i18n/translations.js`. UI copy for responders (dashboard, volunteer, transparency) is English; citizen-facing report/home copy is localized.
- **Comments:** only where the *why* isn't obvious — the triage rule, the offline queue retry semantics, and PII redaction. No narration of obvious code.
