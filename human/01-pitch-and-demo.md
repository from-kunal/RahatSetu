# 01 · Pitch & live demo

Everything you need to sell RahatSetu to judges in under 3 minutes, and to run the demo without surprises.

---

## 1. The 90-second pitch (say this)

> **Hook.** "Every monsoon, the Mohana river floods Tikapur. Relief does arrive — but it arrives late, twice at the same house, or not at all at the house that needed it most: the one with an elderly grandmother, no man at home, and no phone signal."
>
> **Problem.** "Today coordination runs on phone calls and paper lists. The ward office doesn't know what's already been delivered, so rice goes twice to one tole while a pregnant woman two streets away waits. And nobody outside the office can check."
>
> **Solution.** "RahatSetu — राहत सेतु, 'relief bridge' — is one shared map for Tikapur. A household reports in Nepali, Tharu or Doteli with **no login** and **no internet** — the report waits on the phone and sends itself when the signal returns. The moment it lands, our triage rule marks SOS, woman-headed, elderly, pregnant, disabled and chronically ill households as **HIGH priority automatically** — no clerk decides who is urgent. The ward control room sees it as a **red dot with a sound alert**, assigns a Red Cross volunteer with an exact item and quantity, and the volunteer closes the task only with the **household's OTP**. That single confirmation updates godown stock and the **public transparency ledger** — house ID, ward, need, status, date, and never a name or phone number."
>
> **Proof.** "This is not a mock-up. It's running end-to-end right now: 60 households seeded, 45 already served, and in the next two minutes we'll take that to 46 with one live SOS."

### Three lines to remember

1. **Offline-first reporting** in three languages — works when the network doesn't.
2. **Automatic vulnerability triage + duplicate flagging** — no one left, nothing doubled.
3. **OTP-verified delivery + public ledger** — every relief item is traceable, and personal data stays private.

---

## 2. Before the judges arrive (5-minute setup)

1. Backend running and freshly seeded:
   ```bash
   cd backend && npm run seed && npm run dev
   ```
2. Frontend running: `cd frontend && npm run dev` → http://localhost:5173
3. Open **two separate browser profiles** — this matters because the login token lives in `localStorage`, which is shared between tabs of the same profile:
   - **Browser A (normal Chrome)** — Ward Admin. Open `/login`, click **Login as Ward Admin**, land on `/dashboard`. *Clicking this button also unlocks browser audio so the SOS beep works later.* Open `/transparency` in a second tab of the same browser (it needs no login).
   - **Browser B (Safari, Firefox, or an Incognito window)** — the "volunteer's phone". Keep it on `/login` for now.
   - A third tab anywhere: `/report` — the "citizen's phone".
4. Check the dashboard shows: **Pending 10, High priority 4, Delivered 45/60**, map dots (red/amber/green), godown stock cards, 3 shelters.
5. Optional: zoom the browser to 110–125% so the back row can read it.

> If you ever need to reset mid-event: `cd backend && npm run seed` (backend can stay running). Then refresh the browser tabs.

---

## 3. The 5-step live demo (this is the winning flow)

### Step 1 — Offline SOS report (30 sec)

On the `/report` tab:

1. Tap the language toggle: **नेपाली → Tharu → नेपाली** — "the same form in three languages."
2. Fill:
   - **Name**: `Sita Tharu` · **Phone**: `9848012345`
   - **Ward**: `Ward 6` · **Tole**: `Thapapur Tole` · **Family size**: `5`
   - **Need chips**: `चामल / Rice` and `औषधि / Medicine`
   - **Household situation**: `महिला नेतृत्व / Woman-headed` and `जेष्ठ / Elderly`
   - **Urgent SOS**: switch **ON** (card turns red)
   - **Get GPS**: optional — allow location, or skip; the map places it inside Tikapur either way.
3. Open DevTools (F12) → **Network** tab → set throttling to **Offline**. *(Or turn off Wi-Fi.)* Point out the pill at the top of the form flips to **नेट छैन - अफलाइन मोड**.
4. Tap **राहत माग्नुहोस् / Submit**.

**Expected:** an amber confirmation card — *"सेभ भयो! नेट आएपछि आफै पठाइनेछ।"* ("Saved! Will send by itself when the network returns.") showing **TIK-061** and **उच्च प्राथमिकता / HIGH PRIORITY**. A thin banner appears at the top: *"1 saved report waiting to sync..."*.

**Say:** *"No signal, no problem. The report is in the phone's local storage, not lost."*

### Step 2 — Network returns → live dashboard alert (20 sec)

Switch DevTools back to **Online** *(or turn Wi-Fi back on)*.

**Expected within ~1 second, without touching the dashboard:**
- The queue banner disappears (the report auto-syncs to `POST /api/needs`).
- On the **dashboard tab**: a **two-tone chime** plays, a toast appears — *"New SOS · TIK-061 · Thapapur Tole · high priority"* — and **TIK-061** is prepended to the top of the request list with red `SOS` + `HIGH PRIORITY` badges. A red dot appears on the map (click it to show the popup).
- Pending count goes **10 → 11**.

**Say:** *"The server pushes it over Socket.io to every open dashboard in Tikapur. It's HIGH priority because our triage rule saw SOS, a woman-headed household and an elderly member — automatically."*

### Step 3 — Admin assigns Ram (15 sec)

On the dashboard, on the **TIK-061** card:

1. Tap **Assign volunteer**.
2. Volunteer is pre-selected as **Ram Prasad Chaudhary**; item is pre-selected **Rice**, quantity **25** (kg). Leave as is (or show the dropdowns).
3. Tap **Confirm assign**.

**Expected:** toast *"Assigned TIK-061 to Ram Prasad Chaudhary - 25 rice"*; the card's left border and status pill turn **assigned (amber)**; the map dot turns **amber**; the "Assigned" counter goes up by one. *(Tip: if the card disappears because the status filter is set to "Pending", set the filter back to "All status" — the default is "All status".)*

**Say:** *"One household, one volunteer, one exact quantity — no overlapping trips."*

### Step 4 — Ram delivers with OTP (30 sec)

In **Browser B** (the volunteer's phone):

1. `/login` → tap **Login as Ram Volunteer** → lands on `/volunteer`.
2. Show the task card: **TIK-061 · Deliver 25 kg Rice · PRIORITY: SOS + Woman-headed + Elderly**, the household's name and tap-to-call phone, and **Open Map (Google Maps)**.
3. Type OTP **`1234`** (the shared demo OTP; wrong OTP is rejected — you can show that first if you like).
4. Tap **Mark Delivered**.

**Expected:** toast *"Delivered TIK-061 - verified with OTP. Godown stock updated."*; task moves to **Completed**. Back on **Browser A's dashboard**: the TIK-061 dot turns **green**, the card shows *"Delivered - verified with OTP"*, the **Rice stock card drops 800 → 775 kg**, and **Delivered goes 45 → 46**.

**Say:** *"The OTP is the proof of hand-over. Only the household has it, so nobody can mark a delivery that didn't happen. Stock decrements in the same request."*

### Step 5 — Public transparency (20 sec)

Switch to the `/transparency` tab (refresh if you want, though it also updates live):

- **Households served: 46/61** (was 45/60). Point at the ward progress bars and the **Stock used** panel — Rice has increased.
- In the search box type `TIK-061` → the row shows **Ward 6 · Rice, Medicine · delivered · timestamp**.
- Point out the footer: *"Names, phone numbers and home locations are never published."*

**Say:** *"This is the anti-corruption page. Any journalist, any ward member, any citizen can check what was promised, what was delivered and when — without exposing a single household's identity. That's RahatSetu: no duplication, no one left."*

---

## 4. If something goes wrong on stage (fallbacks)

| Symptom | Quick fix |
| --- | --- |
| No chime on the dashboard | Browsers block audio until the tab has had a click. Click once anywhere on the dashboard, then redo step 1–2. The visual toast and list update work regardless. |
| Report tab shows "नेट छैन" even when online | DevTools throttling is still on "Offline", or the machine really has no network. |
| Offline report didn't sync when back online | Click the page body once, or refresh the `/report` tab — the app retries the queue on load. Still stuck? Check backend is running, then refresh. |
| Dashboard empty / "Could not load needs" | Backend is down or the token expired. Restart `npm run dev` in `backend/`, log out and log in again via `/login`. |
| Assigned card vanished from the list | Status filter is set to "Pending". Switch to "All status". |
| Wrong browser logged in as the other role | Log out, or use the other browser profile. Admin and volunteer sessions don't coexist in one browser profile. |
| Want a clean slate | `cd backend && npm run seed`, then refresh all tabs. |

Full troubleshooting table: [04-runbook-and-troubleshooting.md](04-runbook-and-troubleshooting.md).

---

## 5. Judge Q&A — prepared answers

**"Does it really work offline?"**
Yes. When `navigator.onLine` is false — or when the request simply fails because the backend is unreachable — the report is saved to `localStorage` under `rahat_offline_queue` and shown as "Saved". The `online` event (and page load) triggers `syncQueue`, which POSTs each queued report and only removes it on success or a permanent 4xx validation error. Nothing is lost on a flaky 3G connection.

**"How do you prevent duplicate relief?"**
Two layers. (1) Every household has a house ID (`TIK-XXX`); a new report for a house that already has an open (pending) report is flagged `isPotentialDuplicate` and the control room sees a warning before dispatching. (2) Once assigned, the need leaves the pending queue and is tied to one volunteer and one delivery, so two volunteers can't both be dispatched for the same open case.

**"How is priority decided? Isn't it arbitrary?"**
It's a transparent, auditable rule in `Need.computeUrgency`: **HIGH** if SOS, or any vulnerable member (elderly, disabled, pregnant, child, chronic illness), or a woman-headed household; **MEDIUM** if family ≥ 5 or medicine/water is requested; otherwise **LOW**. It lives in one function on the server and is applied to every report identically.

**"How do you know the delivery actually happened?"**
The volunteer can only close a task with the household's OTP (`1234` in the demo; generated per distribution in the model). Only the assigned volunteer (or the ward admin) can submit it. On success the need becomes `delivered`, stock is decremented, and the public ledger updates. A photo-proof URL can be attached.

**"What about privacy? You're publishing a ledger."**
The public endpoint `GET /api/public/transparency` uses a MongoDB projection that returns **only** `houseId, ward, needType, status, deliveredAt` — no name, no phone, no coordinates. Names and phones are visible only to authenticated ward admins and to the volunteer assigned to that household. Even the realtime channel enforces this: sockets that don't present a ward-admin JWT receive a **redacted** copy of every `new-need` / `need-updated` event (name and phone stripped), and our automated test asserts both the REST response and the socket payloads contain no PII.

**"What if two people report the same house at the same moment?"**
The duplicate check flags the second one as a potential duplicate; the admin verifies by phone before acting. A production version would add a unique partial index on `(houseId)` for open statuses and a short dedupe window — noted in the roadmap.

**"Is the DHM alert real?"**
It's a mocked DHM/BIPAD feed stored in the `Alert` collection (red alert: Mohana at 6.2 m, evacuate to Janaki School). The API shape is deliberately the one a real DHM/BIPAD or SMS gateway integration would fill — swapping the mock for a cron/ETL job is a drop-in change.

**"Why MongoDB, and why Socket.io?"**
The data is document-shaped (a need has variable lists of needs and vulnerabilities) and the team needed to move fast. Socket.io gives push updates in both directions of the workflow: new report → dashboard instantly, and status changes → every open screen instantly. In production it scales horizontally with the Redis adapter.

**"Does it work on a basic phone?"**
The report page is mobile-first, works in a browser with no install, and the PWA manifest allows installing it on Android. The roadmap adds an SMS/IVR intake channel for feature phones, which is how many flood-affected households in Kailali actually communicate.

**"What's your business / deployment model?"**
It's a ward-level SaaS for municipalities and ward offices: one deployment per rural municipality, with Red Cross / volunteer networks as the delivery arm. Cost is tiny — a Node server and a managed MongoDB — and the transparency page doubles as the accountability product for donors and local government.

**"What did you build vs. what is mocked?"**
Built and running: reporting, triage, duplicate flag, JWT auth with three roles, live map dashboard with sound, volunteer assignment, OTP delivery, stock decrement, shelters, public ledger, offline queue, 3-language UI, PWA shell, and 69 automated end-to-end checks. Mocked: the DHM/BIPAD alert feed, the OTP being fixed to `1234`, and photo proof being a URL rather than an upload. Each has a clear production path in [05-handoff-and-roadmap.md](05-handoff-and-roadmap.md).

---

## 6. How the demo maps to the problem statement (CD-04)

| What judges look for | Where RahatSetu shows it |
| --- | --- |
| Real disaster-response need | Flood-specific: Mohana red alert, shelters, women-headed households (men working in India), offline-first for damaged networks |
| Coordination between actors | Citizen ↔ Ward control room ↔ Red Cross volunteer ↔ public, all on one live state |
| Innovation | Auto-triage rule, duplicate flag, OTP-verified closure, offline queue with auto-sync, multilingual form |
| Accountability | Public transparency ledger with no PII; stock usage computed from delivered distributions |
| Feasibility | Working prototype; simple, free-tier-friendly stack; 69 automated checks; 5-step demo works end-to-end |
