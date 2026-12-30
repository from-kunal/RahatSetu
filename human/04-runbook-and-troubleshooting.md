# 04 · Runbook & troubleshooting

Everything needed to get RahatSetu running from zero and to keep it alive on demo day.

---

## 1. What you need

| Tool | Version | Notes |
| --- | --- | --- |
| Node.js | 18 or newer | Built and tested on Node 26 / npm 11 |
| npm | 9+ | ships with Node |
| MongoDB | 7.x local, **or** free MongoDB Atlas | The app needs a running MongoDB — see §2 |
| Browser | Chrome / Edge / Firefox / Safari | Two separate profiles/browsers for the demo (admin + volunteer) |

No Docker, no Python, no native build tools required.

---

## 2. Getting a MongoDB

Pick **one**:

### Option A — MongoDB Atlas (recommended for demo day; works anywhere)

1. Sign in at https://www.mongodb.com/cloud/atlas (free M0 cluster).
2. **Database Access** → add a user (e.g. `rahat`) with a password.
3. **Network Access** → add IP `0.0.0.0/0` (allow from anywhere — fine for a hackathon demo; tighten later).
4. **Connect → Drivers** → copy the connection string. It looks like:
   ```
   mongodb+srv://rahat:<password>@cluster0.xxxxx.mongodb.net/rahatsetu?retryWrites=true&w=majority
   ```
   Make sure the database name `rahatsetu` is in the string (before the `?`).

### Option B — Local MongoDB (Homebrew, macOS)

```bash
brew tap mongodb/brew
brew install mongodb-community@7.0
brew services start mongodb-community@7.0
# connection string:
# mongodb://127.0.0.1:27017/rahatsetu
```

### Option C — Docker

```bash
docker run -d --name rahat-mongo -p 27017:27017 mongo:7
# connection string:
# mongodb://127.0.0.1:27017/rahatsetu
```

---

## 3. Environment files

The repo ships working `.env` files with local defaults. **You only need to edit `backend/.env`** to point at your MongoDB (Atlas or local). If `.env` is ever missing, copy `.env.example`.

**`backend/.env`**

```env
MONGO_URI=mongodb://127.0.0.1:27017/rahatsetu      # <- replace with your Atlas URI if using Atlas
JWT_SECRET=rahatsetu_2026_secret
PORT=5001
CLIENT_URL=http://localhost:5173
```

**`frontend/.env`**

```env
VITE_API_URL=http://localhost:5001/api
VITE_SOCKET_URL=http://localhost:5001
```

| Variable | Used by | Meaning |
| --- | --- | --- |
| `MONGO_URI` | backend `config/db.js`, `seed.js` | MongoDB connection string |
| `JWT_SECRET` | backend `middleware/auth.js`, `socket.js` | signing key for login tokens |
| `PORT` | backend `server.js` | API + Socket.io port (default 5001) |
| `CLIENT_URL` | backend `server.js`, `socket.js` | allowed CORS origin(s), comma-separated. `localhost:5173` and `127.0.0.1:5173` are always allowed as a safety net |
| `VITE_API_URL` | frontend `services/api.js` | REST base URL |
| `VITE_SOCKET_URL` | frontend `services/socket.js` | Socket.io server URL |

> If you change the backend port, update **both** `PORT` in `backend/.env` and `VITE_API_URL` / `VITE_SOCKET_URL` in `frontend/.env`, then restart both dev servers.

---

## 4. Start everything

```bash
# Terminal 1 — backend
cd backend
npm install
npm run seed      # wipes + rebuilds demo data (prints counts and login details)
npm run dev       # nodemon; http://localhost:5001

# Terminal 2 — frontend
cd frontend
npm install
npm run dev       # http://localhost:5173
```

Expected backend output:

```
[db] connected: ...
[api] RahatSetu backend running on http://localhost:5001
[api] CORS allowed: http://localhost:5173, http://127.0.0.1:5173
```

Expected seed output (key lines):

```
[seed] done: { users: 3, shelters: 3, stock: 5, needs: 60, pending: 10, assigned: 5, delivered: 45, highPriorityOpen: 4, distributions: 50, alerts: 1 }
[seed] next house id: TIK-061
[seed] login: admin@tikapur.gov.np / admin123 | ram@redcross.org / ram123 | sita@redcross.org / sita123
```

Smoke-check the API:

```bash
curl http://localhost:5001/api/health
curl http://localhost:5001/api/public/transparency | head -c 400
```

### Pages

| URL | Who | What |
| --- | --- | --- |
| http://localhost:5173/ | everyone | Home: DHM red alert, 45/60 served, how it works, shelters |
| http://localhost:5173/report | registered, signed-in users | Citizen report form — Nepali / Tharu / Doteli, works offline |
| http://localhost:5173/transparency | everyone (no login) | Public ledger: ward progress, stock used, household table |
| http://localhost:5173/login | responders | 3 one-tap demo logins |
| http://localhost:5173/dashboard | wardAdmin | Live map, request list, assign volunteers, stock, shelters |
| http://localhost:5173/volunteer | volunteer | My tasks, Open Map, Mark Delivered with OTP |

### Demo accounts

| Role | Email | Password |
| --- | --- | --- |
| Ward Admin | `admin@tikapur.gov.np` | `admin123` |
| Volunteer — Ram | `ram@redcross.org` | `ram123` |
| Volunteer — Sita | `sita@redcross.org` | `sita123` |

Delivery OTP for every task: **`1234`**.

### Production build (optional)

```bash
cd frontend && npm run build      # outputs frontend/dist/
npm run preview                   # serves the build locally (default port 4173)
```

If you preview on port 4173, the backend CORS allow-list won't include it — add `http://localhost:4173` to `CLIENT_URL` in `backend/.env` and restart the backend.

---

## 5. Demo-day checklist (T-10 minutes)

- [ ] MongoDB reachable (Atlas cluster not paused; IP allow-list still has your network — venue Wi-Fi may have a different public IP than your home; `0.0.0.0/0` avoids this).
- [ ] `cd backend && npm run seed` — confirms counts `delivered: 45, pending: 10, highPriorityOpen: 4`.
- [ ] Backend running (`npm run dev`), health check returns `ok: true`.
- [ ] Frontend running (`npm run dev`), home page shows the red **Mohana River** banner and **45/60** served.
- [ ] **Browser A** (normal): `/login` → *Login as Ward Admin* → dashboard shows Pending 10, High priority 4, Delivered 45/60, map dots, stock, shelters. Open `/transparency` in a second tab. Click once on the dashboard so audio is unlocked.
- [ ] **Browser B** (Safari / Firefox / Incognito): `/login` ready. (Do **not** log in as Ram yet — or do, and just leave it; each browser profile has its own `localStorage`.)
- [ ] Third tab: `/report`.
- [ ] Screen zoom 110–125%; close notifications; silence Slack/WhatsApp on the demo laptop.
- [ ] Know the reset command: `cd backend && npm run seed` then refresh all tabs.

---

## 6. Simulating "no network" for the offline demo

### Method 1 — DevTools (most reliable, recommended)

On the `/report` tab: F12 → **Network** tab → throttling dropdown → **Offline**. Fill the form, submit → amber "Saved" card. Then set throttling back to **No throttling** (or **Online**) → the queue syncs within a second.

### Method 2 — Turn Wi-Fi off/on

Works the same way (`navigator.onLine` flips and fires `online`/`offline` events). Map tiles will be grey while offline — that's expected. Note that on some laptops turning Wi-Fi off also drops the connection to a *local* MongoDB if MongoDB is on another machine; Atlas is unaffected.

### Method 3 — Stop the backend (no DevTools needed)

Stop the backend (`Ctrl+C`), submit the report → the POST fails with a network error → the report is queued (same "Saved" card). Start the backend again, then **refresh the `/report` tab** (or toggle DevTools offline → online once). The app retries the queue on load and on the `online` event.

### Inspecting the queue

DevTools → **Application → Local Storage → http://localhost:5173**:

- `rahat_offline_queue` — array of queued report payloads (`localId`, `queuedAt`, + the form fields). It empties as reports sync.
- `token`, `user` — the logged-in responder (set after login, removed on logout).

To pre-seed a queued report by hand (backup plan if the form misbehaves on stage):

```js
// paste in the DevTools console on http://localhost:5173/report, then toggle offline->online or reload
localStorage.setItem('rahat_offline_queue', JSON.stringify([{
  localId: 'local-backup', queuedAt: new Date().toISOString(),
  houseId: 'TIK-061', reporterName: 'Sita Tharu', phone: '9848012345', ward: 6, tole: 'Thapapur Tole',
  familySize: 5, womanHeaded: true, vulnerable: ['elderly'], needType: ['rice', 'medicine'],
  isSOS: true, lat: 28.5255, lng: 81.1025
}]));
location.reload();
```

---

## 7. Automated tests

```bash
cd backend
npm test
```

- Starts an **in-memory MongoDB** via `mongodb-memory-server` (first run downloads a `mongod` binary of ~80 MB — needs internet once; afterwards it's cached).
- Runs the real `seed.js` against it, boots the real Express + Socket.io server on port **5055**, and checks the demo workflow, auth/role guards, initial-admin bootstrap, production demo-login rejection, duplicate flag, stock decrement, socket events + PII redaction, and public-endpoint privacy.
- The test prints the passing/failed check totals at the end.
- Uses ports 5055 and an ephemeral Mongo port, so it does not clash with a running dev backend.
- `mongodb-memory-server` and `socket.io-client` are **devDependencies** used only by this test; the running app doesn't need them.

Quick API test without the app (backend running):

```bash
# login as admin
TOKEN=$(curl -s -X POST http://localhost:5001/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@tikapur.gov.np","password":"admin123"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')

# summary
curl -s http://localhost:5001/api/dashboard/summary -H "Authorization: Bearer $TOKEN"

# public SOS report (no auth)
curl -s -X POST http://localhost:5001/api/needs -H 'Content-Type: application/json' \
  -d '{"houseId":"TIK-061","reporterName":"Sita Tharu","phone":"9848012345","ward":6,"tole":"Thapapur Tole","familySize":5,"womanHeaded":true,"vulnerable":["elderly"],"needType":["rice","medicine"],"isSOS":true}'

# transparency
curl -s http://localhost:5001/api/public/transparency | head -c 600
```

---

## 8. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Backend exits with `[fatal] failed to start: ... ECONNREFUSED 127.0.0.1:27017` | MongoDB isn't running / wrong `MONGO_URI` | Start local mongod (`brew services start mongodb-community@7.0`) or switch `MONGO_URI` to Atlas |
| Atlas error `bad auth` / `querySrv ENOTFOUND` | Wrong password or malformed URI / no internet | Re-copy the Atlas connection string, URL-encode special characters in the password, check internet |
| Atlas error about IP not whitelisted | Network Access list doesn't include your IP | Add `0.0.0.0/0` (demo) or your current IP in Atlas → Network Access |
| `EADDRINUSE :5001` | Another process on port 5001 (often an old backend) | `lsof -ti:5001 \| xargs kill -9` — or change `PORT` in `backend/.env` and both `VITE_*` URLs in `frontend/.env` |
| Vite starts on port 5174 instead of 5173 | 5173 is taken | Kill the process on 5173 (`lsof -ti:5173 \| xargs kill -9`). Otherwise the browser origin won't match CORS/`CLIENT_URL` — add the new origin to `CLIENT_URL` if you must keep it |
| Browser console: CORS error / "blocked by CORS policy" | Frontend origin not in backend allow-list, or backend not running | Use `http://localhost:5173` (not a LAN IP). To demo from a phone on the same Wi-Fi, add `http://<laptop-ip>:5173` to `CLIENT_URL` and point the phone's browser there (and set `VITE_API_URL`/`VITE_SOCKET_URL` to the laptop IP) |
| Dashboard shows "Could not load needs" / empty | Not logged in as admin, or token expired/invalid (e.g. `JWT_SECRET` changed), or backend down | Log out → `/login` → *Login as Ward Admin*; check backend terminal |
| Login page says "Invalid email or password" for the demo buttons | DB not seeded, or seeded against a different database | `cd backend && npm run seed`, confirm `MONGO_URI` database name |
| `/login` bounces to `/` or `/dashboard` shows a blank / redirects home | You're logged in as the other role in this browser profile (token is shared across tabs) | Log out, or use the other browser profile |
| Dashboard has no sound on a new SOS | Browser autoplay policy (no user interaction in that tab yet) | Click once anywhere on the dashboard; system volume / tab not muted. The toast and list still update |
| Dashboard doesn't get live updates but data loads | Socket blocked or `VITE_SOCKET_URL` wrong; check the pill "Reconnecting..." | Confirm `VITE_SOCKET_URL=http://localhost:5001`, backend running, no browser extension blocking websockets. Refresh |
| Report submitted offline never syncs | Backend was down when network returned, or the tab never got an `online` event | Make sure backend is up, then refresh the `/report` tab (queue drains on load). Check `rahat_offline_queue` in Local Storage |
| Report form shows "नेट छैन - अफलाइन मोड" while online | DevTools throttling still "Offline", or browser offline mode | Set throttling to "No throttling" |
| Transparency shows 46/61 instead of 45/60 | The demo report was already submitted | `npm run seed`, refresh |
| Transparency page is empty | Backend down or never seeded | Check backend, run seed |
| Map is grey / tiles missing | No internet to OpenStreetMap tile servers (offline, firewall) | Dots and popups still work on the grey canvas; switch to a hotspot |
| "Get GPS" fails | Permission denied, or the page isn't on `localhost`/HTTPS | Allow location, or simply type the tole — the map uses a fallback position inside Tikapur |
| `npm test` fails downloading mongod | First run needs internet to fetch the binary | Retry on a network, or point `MONGOMS_SYSTEM_BINARY` to a local `mongod` binary |
| `npm install` prints "install-scripts ... not covered by allowScripts" (esbuild) | Newer npm blocks postinstall scripts by default | Harmless here — Vite still builds. If a build ever fails: `npm approve-scripts esbuild` (or `npm rebuild esbuild`) inside `frontend/` |
| Volunteer page has no tasks | Logged in as admin, or nothing is assigned to that volunteer | Log in as Ram/Sita; on the dashboard assign a need to them. Seeded tasks exist for both |
| "Invalid OTP" on delivery | Typed something other than `1234` | Use `1234` (shown as a hint on the page) |
| Assign fails with "Volunteer not found" | Stale volunteer list after a re-seed | Refresh the dashboard (re-seed deletes and recreates users with new ids) |

---

## 9. Resetting between demo rounds

```bash
cd backend
npm run seed
```

Then refresh every browser tab (and log in again if you re-seeded — user IDs change but the JWT still resolves the same emails; if anything looks odd, log out and back in). Seeding while the backend is running is safe: Mongoose reconnects queries to the same database; the next request sees fresh data.

If you want to wipe without re-seeding: drop the database (`mongosh` → `use rahatsetu` → `db.dropDatabase()`) or delete the cluster in Atlas — then run `npm run seed` again.

---

## 10. Sharing / deploying
- The root `render.yaml` deploys the built frontend, Express API, and Socket.IO on one Render web service. Create a Blueprint from the GitHub repository and provide `MONGO_URI` for a **new, empty production database**. Do not point a production instance at the demo database: it contains synthetic households, sample volunteers, and demo assignments. `JWT_SECRET` is generated by Render. Never run the demo seed script against production; it clears application collections and now refuses to run when `NODE_ENV=production`.
- Public registration always assigns the `citizen` role. Production login hides the one-tap demo cards and rejects the publicly documented demo accounts. The first ward administrator is created with the one-time bootstrap flow below; later responder accounts must be provisioned through a controlled administrator-only process, not public registration.
- **Create the first administrator:** in Render Environment, set `BOOTSTRAP_ADMIN_TOKEN` to a cryptographically random value of at least 32 characters. Keep it private and temporary. After the service is live, make one `POST` request to `/api/auth/bootstrap-admin` with header `x-bootstrap-token: <your token>` and JSON body `{"name":"Your name","email":"your-work-email","password":"a-unique-password-of-at-least-12-characters"}`. The endpoint only creates an admin when no non-demo admin exists; it can be used once, and concurrent/repeated use is rejected. After it succeeds, immediately remove `BOOTSTRAP_ADMIN_TOKEN` in Render and save the environment. Do not paste the token or password into chat, source control, or a public screenshot.
- Render Free is for prototypes, not dependable emergency operations: it sleeps when idle and has no shell access or persistent disk. Choose a suitable paid plan and separately configure database backups, monitoring, recovery drills, incident contacts, least-privilege access, data-retention rules, and an offline phone/radio/paper fallback before any real household data is collected.
- Email uses the Gmail API over HTTPS. Render Free blocks outbound SMTP ports `25`, `465`, and `587`, so SMTP-based mailers will hang or fail. Enable the Gmail API and create OAuth credentials with the `https://www.googleapis.com/auth/gmail.send` scope; configure `GOOGLE_USER`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REFRESH_TOKEN` in Render's Environment settings. Never commit these values, and rotate any credentials that have been shared.
- Deploys do not run `npm run seed`. Seed only a dedicated local/demo database manually; the seed command clears the app's collections.
- Use synthetic data for a public prototype. Do not put database credentials, email OAuth tokens, or real household information in Git or frontend environment variables. Configure Atlas Network Access for the Render service's outbound IPs.
- HTTPS is required for browser geolocation on non-localhost origins.
