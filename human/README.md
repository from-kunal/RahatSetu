# RahatSetu — राहत सेतु, Tikapur

> **CD-04 · Disaster response and relief coordination**
> *No Duplication. No One Left.*

RahatSetu is an offline-first relief coordination system for Tikapur (Ward 6 & 7, Kailali). When the Mohana river floods:

1. A registered, signed-in household **reports a need in Nepali, Tharu or Doteli** — reports can queue on the device when offline.
2. The report is accepted immediately, including SOS reports; an optional email can receive a delivery confirmation later.
3. The server **auto-triages** the report (SOS, woman-headed, elderly, pregnant, disabled, chronically ill ⇒ HIGH priority) and **flags duplicates** from the same house.
4. The ward control room sees every open case on a **live map**, gets a **sound alert** on each new SOS, and **assigns a Red Cross volunteer** with an item and quantity.
5. The volunteer **uploads a handover photo and marks the task delivered** — which **decrements godown stock automatically**.
6. The public **`/transparency` ledger** updates instantly: house ID, ward, need, status, date — **never names, phone numbers or email addresses**.

---

## This folder (`human/`) — read in this order

| Doc | What it gives you | Best for |
| --- | --- | --- |
| [01-pitch-and-demo.md](01-pitch-and-demo.md) | 90-second pitch script, the exact 5-step live demo, judge Q&A | Pitching to judges |
| [02-architecture.md](02-architecture.md) | System diagram, data model, every API endpoint, realtime events, offline-first & privacy design | Understanding the "how" |
| [03-code-walkthrough.md](03-code-walkthrough.md) | File-by-file tour of backend and frontend, key functions, why each decision was made | Teammates reading / extending the code |
| [04-runbook-and-troubleshooting.md](04-runbook-and-troubleshooting.md) | Setup from zero, demo reset, simulating offline mode, fixing common failures | Running the demo on demo day |
| [05-handoff-and-roadmap.md](05-handoff-and-roadmap.md) | Verified test results, known limits, production roadmap, glossary | Handoff + "what's next" questions |

---

## Repository map

```
RahatSetu/
├── backend/          Node.js + Express + MongoDB (Mongoose) + Socket.io + JWT   (port 5001)
│   ├── server.js             app entry: middleware, routes, HTTP server, Socket.io
│   ├── .env / .env.example   MONGO_URI, JWT_SECRET, PORT, CLIENT_URL
│   └── src/
│       ├── config/db.js      mongoose connection
│       ├── models/           User, Need, Stock, Distribution, Shelter, Alert
│       ├── routes/           API paths, middleware and controller bindings
│       ├── controllers/      auth, needs, stocks, distributions, dashboard, shelters, public logic
│       ├── middleware/auth.js  JWT verify (protect) + role gate (authorize)
│       ├── utils/            seed.js, houseId.js, items.js, smoke-test.js
│       └── socket.js         Socket.io init + safe emit helper
├── frontend/         React 18 + Vite + Redux Toolkit + React-Leaflet + Socket.io-client  (port 5173)
│   ├── .env / .env.example   VITE_API_URL, VITE_SOCKET_URL
│   ├── public/               manifest.json (PWA), icon.svg, sw.js (app-shell cache)
│   └── src/
│       ├── App.jsx, main.jsx, styles.css
│       ├── store/            store.js + 6 slices (auth, needs, stock, distribution, shelter, offline)
│       ├── services/         api.js (axios + JWT interceptor), socket.js
│       ├── i18n/translations.js   Nepali / Tharu / Doteli labels
│       ├── hooks/useOfflineQueue.js
│       ├── components/       Navbar, MapView, NeedCard, StockCard
│       └── pages/            Home, Report, Dashboard, Volunteer, Transparency, Login
└── human/            You are here — pitch, architecture, code tour, runbook, roadmap
```

Backend and frontend are **fully separate**: separate `package.json`, separate `.env`, separate `node_modules`, no shared build step.

---

## Quick start

```bash
# 1) Backend
cd backend
npm install
#   put your MongoDB URI in backend/.env  (local mongod or free MongoDB Atlas)
npm run seed      # wipes + creates demo data: 60 households, 45 already served
npm run dev       # http://localhost:5001

# 2) Frontend (new terminal)
cd frontend
npm install
npm run dev       # http://localhost:5173
```

**Demo logins** (one-tap buttons on `/login`):

| Role | Email | Password |
| --- | --- | --- |
| Ward Admin (control room) | `admin@tikapur.gov.np` | `admin123` |
| Volunteer — Ram | `ram@redcross.org` | `ram123` |
| Volunteer — Sita | `sita@redcross.org` | `sita123` |

---

## Deploy a public prototype on Render

The root `render.yaml` deploys the Node API, Socket.IO server, and built React app as one HTTPS service. In Render, create a **Blueprint** and provide `MONGO_URI` for a new, empty production database. Render generates `JWT_SECRET`; set a random, temporary `BOOTSTRAP_ADMIN_TOKEN` to create the first administrator via the one-time setup endpoint, then remove it. Public registration always creates citizens, who must confirm the 6-digit email OTP before they can log in; email verification is also required before an admin can promote them to volunteers. Production builds do not expose demo login shortcuts or accept the published demo credentials. Google OAuth variables are optional, but verification and delivery emails require them. Email is sent through the Gmail API over HTTPS because Render Free blocks outbound SMTP ports. Deployments do not run the destructive demo seed script.

The Blueprint currently uses Render's free web-service plan, which sleeps while idle and is intended for prototypes—not emergency operations. A real service needs an appropriately reliable paid plan, backups and recovery testing, monitoring, incident response, access/retention policies, and a tested offline fallback. Do not use real household records until local authorities have approved the workflow and safeguards.

## What is already verified

- `cd backend && npm test` runs automated end-to-end checks against a real Express + Socket.io server and an in-memory MongoDB, including one-time administrator bootstrap and production login protections. This validates prototype behavior; it is not a field-security certification.
- `cd frontend && npm run build` compiles cleanly (Vite production build).

The seeded story the judges will see: **60 households reported, 45 delivered, 15 open (10 pending + 5 assigned, 4 high-priority SOS)**. The demo's new SOS takes served from **45 → 46**.
