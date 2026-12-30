# 02 · Architecture & technical design

This is the document to read if you want to understand **how RahatSetu is put together and why**. It covers the system diagram, the data model, every API endpoint, the realtime channel, the offline-first mechanism, and the privacy design.

---

## 1. Bird's-eye view

```
                         ┌───────────────────────────────────────────────┐
                         │             FRONTEND  (port 5173)             │
                         │   React 18 + Vite · Redux Toolkit · Leaflet   │
                         │                                               │
   Citizen phone ───────▶│  /report        (signed-in, offline-first)    │
   (registered account)  │  /              (public home + DHM alert)     │
                         │  /transparency  (public ledger, no login)     │
   Ward control room ───▶│  /dashboard     (wardAdmin: map + assign)     │
   (wardAdmin login)     │  /volunteer     (volunteer: tasks + OTP)      │
   Red Cross volunteer ─▶│  /login         (3 one-tap demo accounts)     │
                         └───────┬───────────────────────┬───────────────┘
                                 │ REST (axios + JWT)    │ WebSocket (socket.io-client)
                                 ▼                       ▼
                         ┌───────────────────────────────────────────────┐
                         │             BACKEND  (port 5001)              │
                         │        Node.js · Express · Socket.io          │
                         │                                               │
                         │  /api/auth          register, login, volunteers│
                         │  /api/needs         report, list, status      │
                         │  /api/stocks        godown inventory          │
                         │  /api/distributions assign, deliver (OTP)     │
                         │  /api/dashboard     summary counters          │
                         │  /api/shelters      shelter occupancy         │
                         │  /api/public        transparency, alerts      │
                         │                                               │
                         │  middleware/auth.js  protect + authorize      │
                         │  socket.js           emits new-need,          │
                         │                      need-updated,            │
                         │                      stock-updated            │
                         └───────────────────────┬───────────────────────┘
                                                 │ Mongoose
                                                 ▼
                         ┌───────────────────────────────────────────────┐
                         │               MongoDB                         │
                         │  users · needs · stocks · distributions       │
                         │  shelters · alerts                            │
                         └───────────────────────────────────────────────┘
```

**One backend, one frontend, one database.** The frontend never computes business rules (urgency, duplicates, stock decrement) — the server is the single source of truth. The frontend only displays state and sends intents.

### Why this stack

| Choice | Reason |
| --- | --- |
| **Express + Mongoose** | Small team, fast iteration. A `Need` has variable lists (`needType[]`, `vulnerable[]`) — documents fit naturally. |
| **JWT + bcryptjs** | Stateless auth: no session store to lose during a demo or a server restart. Roles (`citizen`, `wardAdmin`, `volunteer`) are embedded in the token. |
| **Socket.io** | The core value is *push*: a new SOS must appear on the dashboard in under a second, and status changes must update every open screen. One shared room (`tikapur`) is enough for a single municipality. |
| **React + Redux Toolkit** | Six small slices map 1:1 to the domain (auth, needs, stock, distributions, shelters, offline). Async thunks keep API logic out of components. |
| **React-Leaflet + OpenStreetMap** | Free, no API key, no billing surprise on demo day. Colored circle markers for status. |
| **Plain CSS (one file)** | No Tailwind build config to break; mobile-first; a small design system in `src/styles.css`. |
| **Vite PWA manifest + shell SW** | Installable on Android; the app shell loads even with weak signal (API calls are never cached). |

---

## 2. Data model

Six collections. Every document has `createdAt` / `updatedAt` (Mongoose timestamps).

### `User` — `backend/src/models/User.js`

| Field | Type | Notes |
| --- | --- | --- |
| `name` | String | required |
| `email` | String | **unique**, lowercase |
| `password` | String | bcrypt hash (cost 10), `select: false` so it never leaves the DB by accident |
| `role` | enum | `citizen` \| `wardAdmin` \| `volunteer` (default `citizen`) |
| `ward` | Number | default 6 |
| `phone` | String | |

Methods: `matchPassword(plain)`, `toPublic()` (returns id, name, email, role, ward, phone — never the hash). A `pre('save')` hook hashes the password whenever it is modified.

### `Need` — the core entity — `backend/src/models/Need.js`

| Field | Type | Notes |
| --- | --- | --- |
| `houseId` | String | e.g. `TIK-078`, indexed, uppercase. Unique per household *for demo purposes* — not enforced by a unique index, duplicates are flagged instead. |
| `reporterName` | String | **private** — never returned by `/api/public/*` |
| `phone` | String | **private** |
| `contactEmail` | String | Optional and private; used only for relief contact (no report OTP) |
| `ward` | Number | default 6 |
| `familySize` | Number | default 1 |
| `womanHeaded` | Boolean | true when the husband works in India — common in Kailali |
| `vulnerable` | `[String]` | `elderly`, `disabled`, `pregnant`, `child`, `chronic_ill` |
| `needType` | `[String]` | `rice`, `dal`, `water`, `medicine`, `tarpaulin`, `shelter` — at least one required |
| `urgency` | enum | `high` \| `medium` \| `low` — **computed by the server** |
| `status` | enum | `pending` \| `assigned` \| `delivered` (default `pending`) |
| `isSOS` | Boolean | urgent life-safety flag |
| `isPotentialDuplicate` | Boolean | set when the same `houseId` already has a `pending` report |
| `lat`, `lng` | Number | nullable — from browser GPS if the citizen allows it |
| `tole` | String | neighbourhood name |
| `deliveredAt` | Date | set when delivered |

**The triage rule** (`Need.computeUrgency`, `backend/src/models/Need.js:38`):

```
HIGH   if isSOS OR vulnerable.length > 0 OR womanHeaded
MEDIUM else if familySize >= 5 OR needType includes medicine OR water
LOW    otherwise
```

It is a single pure static function used both by `POST /api/needs` and by the seed script. Change it in one place and the whole system follows.

**Composite index**: `{ houseId: 1, status: 1 }` makes the duplicate check fast.

### `Stock` — `backend/src/models/Stock.js`

| Field | Type | Notes |
| --- | --- | --- |
| `item` | enum | `rice`, `dal`, `oil`, `salt`, `tarpaulin`, `water_jar`, `medicine_kit` |
| `qty` | Number | ≥ 0 |
| `unit` | enum | `kg`, `pcs`, `packet`, `litre` |
| `warehouse` | String | default `Tikapur Godam` |
| `updatedBy` | ObjectId → User | who last changed it |

Unique compound index on `{ item, warehouse }` — one stock row per item per godown.

### `Distribution` — the assignment + proof of delivery — `backend/src/models/Distribution.js`

| Field | Type | Notes |
| --- | --- | --- |
| `needId` | ObjectId → Need | which household request |
| `volunteerId` | ObjectId → User | who delivers |
| `item` | String | godown item name (normalised: `water → water_jar`, `medicine → medicine_kit`, `shelter → tarpaulin`) |
| `qty` | Number | amount delivered |
| `status` | enum | `assigned` \| `delivered` |
| `otp` | String | default `"1234"` (demo) — the household's proof code |
| `photoUrl` | String | optional proof link |
| `deliveredAt` | Date | set on delivery |

### `Shelter` — `backend/src/models/Shelter.js`

`name`, `ward`, `capacity`, `occupied`, `lat`, `lng`, `contact`, `facilities: [String]`.

### `Alert` — mock DHM / BIPAD flood feed — `backend/src/models/Alert.js`

`source`, `title`, `message`, `level` (`green` | `yellow` | `red`), `time`, `river` (default `Mohana`).

### Relationships

```
User (volunteer) 1 ──── * Distribution * ──── 1 Need
                              │
                              └── item, qty → decrements Stock(item).qty on delivery
Alert (standalone feed)       Shelter (standalone)
```

---

## 3. API reference

Base URL: `http://localhost:5001/api`. All request/response bodies are JSON.
Auth column: **Public** = no token; **Auth** = any logged-in user; **Admin** = `wardAdmin`; **Volunteer** = `volunteer`.

| # | Method & path | Auth | Request body / query | Success response | Side effects |
| --- | --- | --- | --- | --- | --- |
| 1 | `POST /auth/register` | Public | `{ name, email, password, role?, ward?, phone? }` | `201 { user, emailVerificationSent }` | Creates an unverified citizen and emails a 6-digit OTP; the account must confirm the OTP before logging in |
| 2 | `POST /auth/login` | Public | `{ email, password }` | `200 { token, user }` (user has `role`) | Unverified accounts get `403 { message, requiresVerification: true }`; confirm the email OTP first |
| 3 | `GET /auth/me` | Auth | — | `{ user }` | — |
| 4 | `GET /auth/volunteers` | Admin | — | `[{ id, name, email, phone, ward }]` | fills the Assign dropdown |
| 5 | `GET /needs?ward=6&status=pending` | Admin | optional `ward`, `status`, `urgency` | `[Need]` sorted high-urgency first, then newest | — |
| 6 | `POST /needs` | Auth | `{ houseId?, reporterName, phone, contactEmail?, ward, tole, familySize, womanHeaded, vulnerable[], needType[], isSOS, lat, lng }` | `201 Need` | Requires a registered user's login; saves and emits the need immediately; no report-time OTP |
| 7 | `PUT /needs/:id/status` | Admin | `{ status: pending\|assigned\|delivered }` | `409 Conflict` for valid statuses | Deliberately prevents bypassing assignment, delivery OTP, and stock accounting; use the distribution workflow |
| 10 | `GET /stocks` | Auth | — | `[Stock]` | — |
| 11 | `POST /stocks` | Admin | `{ item, qty, unit?, warehouse? }` | `201 Stock` (increments if item exists) | **emits `stock-updated`** |
| 12 | `PUT /stocks/:id` | Admin | `{ qty }` (absolute) or `{ delta }` (relative) | `200 Stock` | **emits `stock-updated`** |
| 13 | `GET /distributions/mine` | Volunteer | — | `[Distribution]` with `needId` populated | — |
| 14 | `GET /distributions` | Admin | — | `[Distribution]` with `needId`, `volunteerId` populated | — |
| 15 | `POST /distributions/assign` | Admin | `{ needId, volunteerId, item, qty }` | `201 Distribution` (status `assigned`, `otp: "1234"`) | Need → `assigned`; **emits `need-updated`** |
| 16 | `PUT /distributions/:id/deliver` | Volunteer (assigned) or Admin | `{ otp, photoUrl? }` | `200 Distribution` (status `delivered`) | validates OTP; Need → `delivered`; **Stock.qty −= qty (clamped at 0)**; **emits `need-updated` + `stock-updated`** |
| 15 | `GET /dashboard/summary` | Admin | optional `ward` | `{ total, pending, assigned, delivered, priorityCount, servedPercent, stockLeft[], shelters[] }` | — |
| 16 | `GET /shelters` | **Public** | — | `[Shelter]` | — |
| 17 | `POST /shelters` | Admin | `{ name, ward, capacity, occupied?, lat, lng, contact?, facilities? }` | `201 Shelter` | — |
| 18 | `GET /public/transparency` | **Public** | — | see below | — |
| 19 | `GET /public/alerts` | **Public** | — | latest 5 alerts, newest first | — |
| 20 | `GET /public/next-house-id` | **Public** | — | `{ houseId: "TIK-061" }` | lets the form show the ID it will get |
| 21 | `GET /health` | Public | — | `{ ok: true, service, time }` | — |

### `GET /api/public/transparency` — the accountability contract

Returns **only** aggregate + non-identifying data:

```jsonc
{
  "generatedAt": "2026-...",
  "lastUpdated": "2026-...",          // newest need.updatedAt
  "totals": { "total": 60, "delivered": 45, "pending": 10, "assigned": 5, "servedPercent": 75 },
  "wards": [ { "ward": 6, "total": 40, "delivered": 30, "assigned": 4, "pending": 6, "servedPercent": 75 } ],
  "needs": [                           // projection: exactly these 5 keys, nothing else
    { "houseId": "TIK-061", "ward": 6, "needType": ["rice", "medicine"], "status": "delivered", "deliveredAt": "2026-..." }
  ],
  "stockUsed":      [ { "item": "rice", "qty": 1125, "unit": "kg" } ],   // sum of delivered distributions
  "stockRemaining": [ { "item": "rice", "qty": 800,  "unit": "kg" } ]
}
```

The Mongoose query uses an explicit projection `{ houseId, ward, needType, status, deliveredAt, createdAt }` and then maps to the 5 public keys, so `reporterName`, `phone`, `lat`, `lng` **cannot** leak even if someone adds fields to the model later. The smoke test asserts this.

### Error format

All errors are `{ "message": "..." }` with status `400` (validation / bad payload), `401` (missing/invalid token), `403` (wrong role or not your task), `404` (not found), `409` (email taken), `500` (unexpected).

---

## 4. Realtime channel (Socket.io)

`backend/src/socket.js` attaches Socket.io to the same HTTP server as Express. On handshake, the server inspects `handshake.auth.token` (the client reads the JWT from `localStorage` via an `auth` callback, so it stays fresh across reconnects):

- valid **wardAdmin** token → socket joins room **`admins`** and receives full need documents (with `reporterName`, `phone`).
- anonymous, citizen or volunteer → socket joins room **`public`** and receives **redacted** need documents (`reporterName` and `phone` removed). That is enough to trigger a re-fetch of the PII-free pages, never enough to leak a household's identity.

When the user logs in or out, `authSlice` calls `reconnectSocket()` so the socket re-handshakes with the new token. Routes call the safe `emit(event, payload)` helper (no-op if Socket.io isn't initialised, e.g. in tests):

| Event | Emitted when | Payload | Who listens |
| --- | --- | --- | --- |
| `new-need` | `POST /api/needs` succeeds (including offline-queue syncs) | `admins`: full `Need`; `public`: redacted `Need` | `/dashboard` (admin) → plays chime, shows toast, prepends to list, refreshes summary. `/transparency` → re-fetches ledger |
| `need-updated` | assign or deliver | `admins`: full `Need`; `public`: redacted `Need` | `/dashboard` (updates card + map dot), `/volunteer` (re-fetches tasks), `/transparency` (re-fetches ledger) |
| `stock-updated` | stock add/update, or a delivery decrements stock | full `Stock` (no personal data) — broadcast to all | `/dashboard` (updates stock card + summary) |

Client side: one shared socket in `frontend/src/services/socket.js`, listeners attached/cleaned up inside `useEffect` in `DashboardPage.jsx`, `VolunteerPage.jsx`, `TransparencyPage.jsx`. If the socket drops, the dashboard pill shows "Reconnecting..." and the client reconnects automatically. The smoke test verifies that an anonymous socket receives a redacted `new-need` while an admin-authenticated socket receives the full document.

---

## 5. Key flows, step by step

### A. Online report → dashboard alert

```
ReportPage.submit
  └─ dispatch(createNeed(payload))            needsSlice.js:31
       └─ navigator.onLine? yes
            └─ POST /api/needs                 needs.js:33
                 ├─ validate name, phone, needType
                 ├─ houseId missing? → nextHouseId()       houseId.js
                 ├─ Need.exists({houseId, status:'pending'}) → isPotentialDuplicate
                 ├─ Need.computeUrgency(...)                Need.js:38
                 ├─ Need.create(...)
                 ├─ emit('new-need', need)                  socket.js
                 └─ 201 Need
       └─ fulfilled → prepend to needs.list, show result card
Dashboard (listening 'new-need')
  ├─ playBeep()  (Web Audio, two tones)
  ├─ prependNeed(need) → top of list
  ├─ toast "New SOS · TIK-061 ..."
  └─ fetchSummary() → counters refresh
```

### B. Offline report → auto-sync

```
ReportPage.submit (DevTools Offline / no network)
  └─ dispatch(createNeed(payload))
       ├─ navigator.onLine === false  →  dispatch(addToQueue(payload))
       │                                   └─ localStorage['rahat_offline_queue'].push({...payload, localId, queuedAt})
       └─ or request fails with no err.response (backend unreachable) → same queue path
  └─ result card: "Saved — will send when the network returns"  (offline: true)

…network returns…
window 'online' event  →  useOfflineQueue.js  →  dispatch(syncQueue())   offlineSlice.js:30
  for each queued item (in order):
     POST /api/needs
       ├─ 2xx            → removeFromQueue(localId)   (server emits 'new-need' → dashboard reacts)
       ├─ 4xx (bad data) → drop it (never blocks the queue)
       └─ network / 5xx  → keep it for the next retry
```

The queue is persisted in `localStorage` so a page refresh or phone restart does not lose reports. It also drains on first load if the app is opened while online.

### C. Assign

```
NeedCard "Assign volunteer" → Confirm assign
  └─ dispatch(assignNeed({needId, volunteerId, item, qty}))    distributionSlice.js:5
       └─ POST /api/distributions/assign                        distributions.js:33
            ├─ need exists & not delivered?  volunteer exists with role 'volunteer'?
            ├─ Distribution.create({needId, volunteerId, item: normalizeItem(item), qty, otp:'1234'})
            ├─ need.status = 'assigned'
            ├─ emit('need-updated', need)
            └─ 201 distribution (needId + volunteerId populated)
       └─ fulfilled → needsSlice sets that need.status = 'assigned'
VolunteerPage (if open) hears 'need-updated' → re-fetches /distributions/mine → task appears
```

### D. Deliver with OTP

```
VolunteerPage "Mark Delivered" (otp, photoUrl)
  └─ dispatch(deliverTask({id, otp, photoUrl}))                distributionSlice.js:15
       └─ PUT /api/distributions/:id/deliver                   distributions.js:75
            ├─ distribution exists & not already delivered?
            ├─ req.user is the assigned volunteer OR wardAdmin?   else 403
            ├─ otp === distribution.otp?                          else 400 "Invalid OTP"
            ├─ distribution.status='delivered', deliveredAt=now, photoUrl
            ├─ need.status='delivered', deliveredAt=now  → emit('need-updated')
            ├─ stock = Stock.findOne({ item: normalizeItem(item) })
            │    stock.qty = max(0, stock.qty - qty)     → emit('stock-updated')
            └─ 200 distribution (populated)
       └─ fulfilled → task moves to "Completed"; dashboard dot turns green; stock card updates
```

### E. Public transparency

`GET /api/public/transparency` runs 5 queries in parallel (`Promise.all`): projected needs, per-ward aggregation, stock remaining, delivered-stock aggregation, newest `updatedAt`. No auth middleware. The frontend page re-fetches on `need-updated` / `new-need` socket events and every 20 seconds as a safety net.

---

## 6. Auth & role matrix

JWT payload `{ id, role }`, signed with `JWT_SECRET`, 7-day expiry, sent as `Authorization: Bearer <token>` by an axios request interceptor (`frontend/src/services/api.js`). The response interceptor clears a stale token on `401`.

| Capability | Public | citizen | volunteer | wardAdmin |
| --- | --- | --- | --- | --- |
| Report a need (`POST /needs`) | no | **yes** | **yes** | **yes** |
| View transparency, alerts, shelters | yes | yes | yes | yes |
| View all needs / summary / volunteers | no | no | no | **yes** |
| Assign volunteer | no | no | no | **yes** |
| View own tasks / deliver with OTP | no | no | **yes (own only)** | yes |
| Add/update stock, add shelter | no | no | no | **yes** |

`protect` verifies the token and loads the user fresh from the DB (so role changes/deletions take effect immediately). `authorize(...roles)` gates by role. Route protection on the frontend (`Protected` in `App.jsx`) is only UX — every rule is enforced again on the server.

---

## 7. Privacy & security design

- **Data minimisation on the public API** — projection-based, tested.
- **PII scoping** — `reporterName` and `phone` are returned to ward admins and assigned volunteers for delivery. `contactEmail` is limited to ward admins and never sent to volunteers or public endpoints. Realtime events are room-scoped: only admin-authenticated sockets receive the full need; every other socket gets an allow-listed summary without personal details. Public pages only use the event as a signal to re-fetch the PII-free transparency endpoint.
- **Report contact email** — optional email is stored as contact information only; the Report Need form does not send or require a report-time OTP. Account email verification (6-digit OTP) is required for login and before an admin can promote a citizen to volunteer.
- **Passwords** — bcrypt (10 rounds), `select: false`, never serialised.
- **OTP gate** — delivery can only be closed by the assigned volunteer (or admin) with the correct OTP; the OTP is per-distribution (fixed `1234` for the demo, generated per row in the schema).
- **Role checks on every write** — assign/stock/shelter are admin-only; deliver checks ownership, not just role.
- **Input validation** — need types and vulnerability keys are validated against allow-lists; qty must be > 0; stock never goes negative.
- **CORS** — allow-list from `CLIENT_URL` plus the two Vite dev origins.
- **Known demo shortcuts (documented, not hidden):** JWT secret and credentials are demo values in `.env`; OTP is static `1234`; no rate limiting on authenticated `POST /needs`; photo proof is a URL. The production path for each is in [05-handoff-and-roadmap.md](05-handoff-and-roadmap.md).

---

## 8. The seed story (why the numbers look the way they do)

`backend/src/utils/seed.js` wipes the six collections and builds a believable day in Tikapur:

| Data | Count | Purpose |
| --- | --- | --- |
| Users | 3 | 1 ward admin, 2 volunteers (Ram, Sita) |
| Shelters | 3 | Janaki Secondary School 145/200 (Ward 6), Tikapur Community Hall 60/150 (Ward 7), Durga Mandir 75/80 (Ward 6 — nearly full) |
| Stock | 5 rows | rice 800 kg, dal 200 kg, water_jar 300 pcs, tarpaulin 120 pcs, medicine_kit 80 packet — all in `Tikapur Godam` |
| Alert | 1 | red: "Mohana River above danger level — 6.2m at Tikapur station. Evacuate to Janaki School." |
| Needs | **60** | TIK-001..TIK-060 around Tikapur (lat 28.52–28.53, lng 81.09–81.11) with Tharu household names |
| — open | 15 | TIK-001..004: **4 high-priority SOS (pending)**; TIK-005..010: 6 normal pending; TIK-011..015: 5 **assigned** to Ram/Sita |
| — delivered | 45 | TIK-016..TIK-060, with a delivered `Distribution` each so "Stock used" on `/transparency` is real |
| Distributions | 50 | 5 active tasks for volunteers + 45 delivered history rows |

Why 60 and not 15? The demo script requires the ledger to read **45/60 served** and move **45 → 46** after one delivery. The 15 open cases are the detailed, named sample households from the brief; the 45 delivered ones give the transparency page and stock-used totals a realistic history. The open non-SOS cases are deliberately low/medium so the dashboard's "High priority" counter is exactly **4** until a new SOS arrives. The PRNG is seeded, so every seed produces the same map.

The next house ID after seeding is **TIK-061**.

---

## 9. Frontend architecture

```
main.jsx
 └─ Provider(store)
     └─ App.jsx  (BrowserRouter + Shell)
          ├─ useOfflineQueue()      global online listener → syncQueue
          ├─ Navbar                 role-aware links, queue badge, logout
          ├─ network banner         offline / syncing / waiting
          └─ Routes
               /              HomePage           public   → /public/transparency, /public/alerts, /shelters
               /report        ReportPage         Protected → POST /needs (online or offline queue)
               /transparency  TransparencyPage   public   → /public/transparency
               /login         LoginPage          public   → POST /auth/login
               /dashboard     Protected(wardAdmin) → /needs, /dashboard/summary, /stocks, /shelters, /auth/volunteers, assign
               /volunteer     Protected(volunteer) → /distributions/mine, deliver
```

**Redux slices** (`frontend/src/store/slices/`):

| Slice | State | Thunks / actions |
| --- | --- | --- |
| `auth` | `user`, `token`, `loading`, `error` | `login`, `logout` (persists to `localStorage`) |
| `needs` | `list`, `loading`, `error`, `lastCreated` | `fetchNeeds`, `createNeed` (offline-aware), `updateStatus`, `prependNeed`, `applyNeedUpdated`; reacts to `assignNeed.fulfilled` / `deliverTask.fulfilled` to flip status |
| `stock` | `list`, `loading`, `error` | `fetchStocks`, `addStock`, `applyStockUpdated` |
| `distribution` | `mine`, `loading`, `error`, `lastAssigned` | `fetchMyTasks`, `assignNeed`, `deliverTask` |
| `shelter` | `list`, `loading`, `error` | `fetchShelters`, `addShelter` |
| `offline` | `queue`, `syncing`, `lastSync` | `addToQueue`, `removeFromQueue`, `clearQueue`, `syncQueue` |

**Components**: `Navbar` (brand, role-aware nav, queue badge), `MapView` (Leaflet map: red/amber/green need dots, blue shelter markers, legend, popups; reports without GPS get a stable in-Tikapur fallback position), `NeedCard` (priority badges, duplicate warning, tags, contact, inline Assign panel with volunteer/item/qty), `StockCard` (quantity + reference bar + low-stock warning).

**Design language** (`frontend/src/styles.css`): crimson = Nepal / emergency and primary action; ink = authority; green = delivered; amber = assigned/in-progress; blue = shelters/water. Mobile-first breakpoints at 1024 / 860 / 640 px. The Report page is built for a 360 px phone screen: large touch targets, 16 px inputs (no iOS zoom), 2-column chips, 5-column number grid.
