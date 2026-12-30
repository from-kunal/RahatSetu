# 05 · Handoff, verification & roadmap

What has been verified, what is deliberately simple, what is mocked, and how this becomes a real ward-level product after the hackathon.

---

## 1. Verification summary

### Backend — `cd backend && npm test`

The test boots an in-memory MongoDB, runs the real seed script, starts the real Express + Socket.io server, and exercises the system over HTTP and websockets.

| Area | Checks |
| --- | --- |
| Public endpoints | health; mock DHM red alert; 3 seeded shelters with exact occupancy; repeated next-house-ID reads stay `TIK-061`; transparency totals 60/45, 10 pending, 5 assigned; ward 6 & 7 progress; stock used aggregated; stock remaining rice 800 kg |
| Privacy | every transparency row has **only** `houseId, ward, needType, status, deliveredAt`; no reporter name/phone anywhere in the public response; anonymous socket gets **redacted** `new-need` (no name/phone) while an admin-authenticated socket gets the full document |
| Auth & roles | wrong password 401; admin/Ram/Sita logins return correct roles; a newly registered citizen cannot log in before email verification (403 `requiresVerification`) and can log in after confirming the OTP; unverified citizens cannot be promoted to volunteer; `GET /needs` 401 without token and 403 for volunteer; ward/status filter works; volunteer list has Ram & Sita; admin-only writes (stock, shelter, summary) return 403 for volunteers |
| Production account safety | first-admin bootstrap requires a private token and can be used once; published demo admin login is rejected in production; public registration remains citizen-only |
| SOS report | public `POST /needs` 201; urgency auto-computed **high** from SOS + vulnerable + woman-headed; starts pending, `isSOS: true`, not duplicate; socket `new-need` fired |
| Assign | `POST /distributions/assign` 201 with status `assigned` and OTP `1234`; need leaves pending; `need-updated` emitted; task appears in Ram's `/distributions/mine` |
| Deliver with OTP | wrong OTP 400; another volunteer (Sita) 403; correct OTP 200 delivered with `deliveredAt`; `need-updated` + `stock-updated` emitted; rice stock 800 → 775 |
| Transparency after delivery | delivered 45 → 46; total 60 → 61; `TIK-061` row delivered with timestamp; rice stock-used increased |
| Duplicate guard | second pending report for a house with an open report → `isPotentialDuplicate: true`; malformed IDs rejected and untrusted high IDs replaced |
| Dashboard & admin writes | summary total 63 / delivered 46 / priorityCount 4, stockLeft + shelters present; admin stock add increments (rice → 800), delta update (→ 790); admin shelter add; direct status bypass rejected with 409; invalid status 400; missing needType 400 |
| Workflow integrity | assignment requires available stock; concurrent OTP submissions deliver once; insufficient stock leaves the task assigned; direct status changes cannot create orphan assignments or bypass OTP/stock accounting |
| Socket configuration | parsed origin allowlist works for `127.0.0.1`; demoted admin JWTs receive only redacted socket payloads |

### Frontend — `cd frontend && npm run build` → production build succeeds

Vite 5 transforms 193 modules; output ~522 kB JS (165 kB gzip) + 45 kB CSS. The only warning is the default chunk-size advisory (Leaflet is most of the bundle; lazy-loading the map is an easy future win).

### Browser walk-through and issue fixed

The T3 browser walk-through completed report → assign to Ram → reject a wrong OTP → deliver with `1234` → public transparency. Offline behavior was simulated in the browser by toggling `navigator.onLine` and dispatching offline/online events; the SOS queued locally, synced on reconnect, appeared on the dashboard, and the public ledger moved from 45/60 to 46/61 with rice stock from 800 kg to 775 kg. The public ledger showed only house ID, ward, need, status and delivery date.

The walk-through exposed an ID-allocation bug: `GET /api/public/next-house-id` used the mutating allocator, so React StrictMode's repeated effect could skip an ID. The endpoint now peeks without consuming the counter, and the smoke suite verifies repeated reads return the same ID. The configured local MongoDB was unavailable, so this browser run used the existing in-memory MongoDB dependency.

The follow-up browser run also verified the retry path while `navigator.onLine` stayed true: with the API stopped, a submitted report remained queued; after restarting the seeded in-memory API, the retry timer synced it and displayed canonical ID `TIK-061`. The admin assigned it to Ram, an incorrect OTP was rejected, and OTP `1234` delivered it. The dashboard showed the live socket connection; the public ledger then showed 46/61 served, rice at 775 kg, and no reporter name or phone.

### Review hardening

The follow-up review findings are covered by the smoke suite and code: house IDs are allocated canonically on report submission (the preview GET is read-only); malformed and attacker-chosen high IDs cannot advance the sequence; the REST and Socket.IO CORS allowlists match; online queues retry after transient failures and return the server-assigned ID to the UI; direct status writes cannot bypass assignment/delivery; delivery uses a conditional claim and stock decrement with compensation on missing stock or a conflicting need update; socket admin privileges are rechecked against the current database role; unstocked oil/salt options are removed; transparency rows use unique keys; and connection errors show port 5001. Delivery is guarded against duplicate concurrent completion, but the multi-document operation is not a MongoDB transaction; production deployment should use a replica set and transaction or a durable reconciliation strategy.

The chime and Leaflet map were visible in the dashboard, but audio playback was not independently audited. Vite also reports its main JavaScript chunk is above the 500 kB advisory threshold; route-level code splitting remains a non-blocking optimization.

---

## 2. What was built beyond the original brief (and why)

The brief listed the required endpoints; a few small glue endpoints were necessary for the six pages to work without hard-coded data:

| Addition | Why it was needed |
| --- | --- |
| `GET /api/auth/volunteers` (admin) | The Assign dropdown must list real volunteers (Ram, Sita) from the DB, not hard-coded names |
| `GET /api/distributions/mine` (volunteer) | The `/volunteer` page needs the logged-in volunteer's tasks with the household details |
| `GET /api/public/next-house-id` | The report form shows the auto house ID (`TIK-061`) before submitting |
| `GET /api/auth/me` | Standard session check |
| `GET /api/distributions` (admin) | Admin view of all assignments; used by the smoke test |
| `GET /api/health` | Quick liveness check for the runbook |
| Socket room split (`admins` vs `public`) + redaction | Without it, any anonymous visitor connected to the socket could see names/phones — this closes that hole |
| `frontend/public/sw.js` + `manifest.json` | "PWA ready": installable app shell; API calls are never cached |

No other features were added — the app has exactly the six pages in the brief.

---

## 3. Honest limitations (know these before a judge asks)

| Area | Current behaviour | Risk | Fix path |
| --- | --- | --- | --- |
| OTP | Fixed `1234` for every distribution; stored in plaintext on the distribution | Predictable | Random 4–6 digit code per assignment, hashed at rest, delivered by SMS to the household's phone, expiry window |
| Public report endpoint | No rate limit / captcha; anyone can POST | Spam / fake reports | `express-rate-limit` per IP/phone, optional phone OTP verification for non-SOS reports, anomaly review queue |
| Admin scope | Any `wardAdmin` sees both Ward 6 and 7 | Fine for one Tikapur control room; wrong for a multi-ward municipality | Scope queries by `req.user.ward` for ward-level admins, add a `municipalityAdmin` role |
| Duplicate detection | Checks `houseId` + `pending` at insert time; not a unique index | Two simultaneous identical reports could both be flagged false/true nondeterministically; duplicate reports are still stored (flagged) | Unique partial index on open statuses or a short time-window dedupe key; merge duplicates instead of storing |
| House ID generation | Max-scan of existing IDs | Two concurrent first-time reports could get the same next ID | Atomic `Counter` collection (`findOneAndUpdate` with `$inc`) |
| Stock | Decremented on delivery with clamp at 0; no reservation when assigned | Stock could be over-promised if many tasks are assigned | Reserve stock on assign, release on cancel, reject delivery if insufficient |
| Photo proof | A URL string entered by the volunteer | No real proof | Upload to S3/Cloudinary from the volunteer page with a compressed image |
| DHM alert | Seeded mock document | Not live | Poll DHM/BIPAD flood API or parse the bulletin; store as `Alert` rows — the API shape already matches |
| Realtime | Single backend instance, in-memory Socket.io rooms | Can't scale horizontally as-is | Socket.io Redis adapter + sticky sessions |
| Auth | 7-day JWT, client-side logout, demo secret | Stolen token valid until expiry; demo credentials public | Short-lived access + refresh tokens, secret rotation, revoke list, HTTPS-only |
| Language | Citizen report + home are localized (ne/tharu/doteli); responder pages are English | Volunteers comfortable in Nepali see English dashboard | Translate dashboard/volunteer/transparency strings via the same `labels` mechanism |
| PWA | App shell cached; offline queue syncs when the app is open and online | No background sync when the app is closed | Workbox background sync, offline map tiles for Tikapur |
| Frontend tests | No component tests | Regressions in UI logic | Vitest + React Testing Library for slices/ReportPage, Playwright for the 5-step flow |
| GPS | Browser geolocation; fails without HTTPS (except localhost) | No coordinates on plain HTTP deployment | Deploy behind HTTPS; fallback hash position already implemented |

None of these block the hackathon demo; all are listed so the team can talk about them credibly.

---

## 4. Production roadmap

### Phase 1 — Pilot-ready (2–4 weeks)
1. Real OTP: random code per distribution, SMS via a local gateway (Sparrow SMS / Twilio), expiry, retry limit.
2. Harden `POST /needs`: rate limiting, `helmet`, request size limits, phone format validation, optional OTP for non-SOS reports.
3. Ward-scoped admin (`req.user.ward`) + a municipality-level role.
4. Atomic house ID counter; unique partial index for open duplicates; merge flow for flagged duplicates.
5. Stock reservation on assign + cancel-assignment endpoint (`PUT /distributions/:id/cancel` releasing the need back to pending).
6. Photo upload to object storage; show thumbnails on the volunteer completed tab and admin view.
7. Deploy: backend on Render/Railway with managed MongoDB Atlas, frontend on Vercel/Netlify, HTTPS, real secrets in env vars; add uptime + error monitoring (Sentry).
8. CI: run `npm test` and `npm run build` on every push; add a Playwright script that performs the 5-step demo.
9. Accessibility pass (keyboard navigation, contrast, ARIA on the custom chips/switch).

### Phase 2 — Field-ready (2–3 months)
1. **SMS/IVR intake channel** for feature phones: `REPORT TIK-078 RICE SOS` → same `Need` document; status replies by SMS.
2. **Live DHM/BIPAD integration** + push/SMS broadcast of red alerts to registered responders.
3. Offline map tiles for Tikapur + Workbox background sync so queued reports send even if the browser is closed.
4. Nepali/Tharu/Doteli for responder pages; voice prompts for low-literacy users.
5. Admin UI for stock intake and shelter occupancy updates (APIs exist; UI is currently API/seed only).
6. Ward reports export (CSV/PDF) for the ward office and donors; audit log of every status change (who, when).
7. Multi-municipality tenancy (municipality id on every collection) for a SaaS model.

### Phase 3 — Scale & sustainability
1. Horizontal scaling (Redis adapter, shared session cache), load testing with simulated flood-day traffic.
2. Privacy & data-retention policy: auto-purge PII after N days, consent text in the report form, DPIA-style review.
3. Integration with relief-fund disbursement and donor reporting (transparency ledger becomes the audit trail).
4. Partnerships: Nepal Red Cross Society Kailali chapter, Tikapur Municipality ward offices, DHM/BIPAD.

---

## 5. Handoff notes for the teammate

### Invariants — do not break these without updating tests and docs

1. **`GET /api/public/transparency` returns only 5 keys per need.** Never add name/phone/lat/lng. The smoke test asserts the exact key set.
2. **Urgency is computed on the server** in `Need.computeUrgency`; the frontend's `estimateUrgency` is display-only for the offline card.
3. **Delivery requires OTP + ownership** (assigned volunteer or wardAdmin) and is the only place that decrements stock.
4. **Socket payloads to the `public` room are redacted**; only `admins` (wardAdmin JWT) get name/phone.
5. **Offline queue semantics:** 2xx → remove, 4xx → drop, network/5xx → keep. Don't "simplify" this or flaky networks will lose reports.
6. **Seed numbers tell the demo story:** 60 needs, 45 delivered, 10 pending, 5 assigned, 4 high-priority open, next ID `TIK-061`, stock rice 800 kg. If you change them, update the smoke test and the pitch script.
7. **Demo logins:** `admin@tikapur.gov.np / admin123`, `ram@redcross.org / ram123`, `sita@redcross.org / sita123`; OTP `1234`.
8. `cd backend && npm test` must stay green and `cd frontend && npm run build` must succeed.

### Where to look first

| If you want to… | Open |
| --- | --- |
| Understand the triage rule | `backend/src/models/Need.js` (`computeUrgency`) |
| Understand offline-first | `frontend/src/store/slices/offlineSlice.js`, `frontend/src/store/slices/needsSlice.js`, `frontend/src/hooks/useOfflineQueue.js`, `frontend/src/pages/ReportPage.jsx` |
| Understand the demo flow | `backend/src/utils/smoke-test.js` (it literally walks the demo), `backend/src/controllers/distributions.controller.js` |
| Change the UI | `frontend/src/styles.css`, then the page in `frontend/src/pages/` |
| Change the seed data | `backend/src/utils/seed.js` (`openSpecs` and the delivered loop) |
| Run the demo | [01-pitch-and-demo.md](01-pitch-and-demo.md), [04-runbook-and-troubleshooting.md](04-runbook-and-troubleshooting.md) |

### Suggested next steps for the team

1. Push the repo (the working tree is ready; `.gitignore` excludes `node_modules` and `dist`).
2. Run the 5-step demo once on the actual demo laptop, following the runbook, with the real venue network.
3. Pick the top 3 Phase 1 items you can finish before judging (recommended: random OTP + SMS mock, rate limiting, photo upload) — and keep the 69 tests green.
4. Rehearse the 90-second pitch in [01-pitch-and-demo.md](01-pitch-and-demo.md) twice out loud.

---

## 6. Glossary

| Term | Meaning |
| --- | --- |
| **RahatSetu (राहत सेतु)** | "Relief bridge" — the project name |
| **Tikapur** | Municipality in Kailali district, Sudurpashchim Province, Nepal; the pilot area (Ward 6 & 7) |
| **Mohana** | River on the Nepal–India border that floods Tikapur; source of the mock red alert |
| **Ward** | Smallest administrative unit of a municipality; Tikapur's affected wards in this demo are 6 and 7 |
| **Tole** | Neighbourhood / hamlet within a ward (e.g. Thapapur Tole) |
| **Godam** | Warehouse / store — "Tikapur Godam" is the relief godown |
| **Tharu / Doteli** | Local languages spoken in the area; the report form supports Nepali, Tharu and Doteli |
| **Woman-headed household** | Household where the husband works abroad (commonly India) and the woman leads — a key vulnerability marker in Kailali |
| **Need** | A household's relief request (the core entity) |
| **Distribution** | The assignment of a volunteer, item and quantity to a need; holds the OTP and delivery proof |
| **OTP** | One-time code the household gives the volunteer to confirm hand-over (`1234` in the demo) |
| **SOS** | Urgent life-safety flag; forces HIGH priority |
| **Triage** | Automatic priority assignment (high/medium/low) from SOS + vulnerability + woman-headed |
| **DHM / BIPAD** | Department of Hydrology and Meteorology / Bipad Portal — Nepal's disaster alert sources (mocked here) |
| **PII** | Personally identifiable information (name, phone, exact location) — never on public endpoints or public sockets |
| **Offline queue** | Reports saved in `localStorage['rahat_offline_queue']` until the network returns |
| **CD-04** | The hackathon problem statement: Disaster response and relief coordination |
