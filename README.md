# RahatSetu — राहत सेतु, Tikapur

**No duplication. No one left.**

A disaster response and relief coordination system for Tikapur, Kailali (Wards 6–7 —
Tharu, Doteli and Nepali speaking communities along the Mohana river), built for
hackathon topic **CD-04: Disaster response and relief coordination**.

🔗 **Live demo:** https://rahatsetu-5c0b.onrender.com

## The problem

When floods hit, relief reaches the wrong houses twice and vulnerable households —
woman-headed homes, the elderly, pregnant women — are missed entirely. Paper lists
and phone calls can't prove who received what.

## What RahatSetu does

- **Citizens report needs** from a mobile-first form in Nepali, Tharu or Doteli —
  with family size, need chips (rice, dal, water, medicine, tarpaulin, shelter) and
  a one-tap **SOS** switch. Works **offline**: submissions queue on the phone and
  sync automatically when the network returns.
- **Smart prioritization** — SOS, woman-headed households and vulnerable members are
  flagged high-priority automatically. Duplicate household IDs are detected and flagged.
- **Ward admin dashboard** — a live map of every need (red = pending, yellow =
  assigned, green = delivered), shelter occupancy, and stock levels. New reports
  arrive in real time with a sound alert.
- **Volunteers deliver with proof** — assigned tasks, then delivery confirmed with
  an OTP and photo; stock is decremented automatically.
- **Public transparency ledger** — anyone can see how many households were served,
  per ward, with no names or phone numbers exposed. Corruption has nowhere to hide.
- **Verified citizen accounts** — email OTP signup, so reports are tied to a real person.
- **Live river alerts** — DHM-style Mohana river level warnings front and centre.

## Demo logins

| Role | Email | Password |
|---|---|---|
| Ward Admin | `admin@tikapur.gov.np` | `admin123` |
| Volunteer (Ram) | `ram@redcross.org` | `ram123` |
| Volunteer (Sita) | `sita@redcross.org` | `sita123` |

Delivery OTP: `1234`. Citizens can register fresh accounts at `/register` (email OTP).

**5-step demo:** report an SOS offline → it syncs and lands on the dashboard →
admin assigns it to Ram → Ram delivers with OTP `1234` → the public transparency
counter ticks up. Try it — that's the whole product.

## Tech stack

- **Backend:** Node.js, Express, Mongoose (MongoDB Atlas), JWT, Socket.IO, Gmail API for OTP emails
- **Frontend:** React + Vite, Redux Toolkit, Leaflet/OpenStreetMap, Socket.IO client, PWA-ready, offline queue
- **Deployed:** one Render web service (`render.yaml` Blueprint) + MongoDB Atlas

Backend and frontend have separate `package.json` and `.env` files — never mixed.

## Run locally

```bash
# Backend (port 5001 by default)
cd backend
cp .env.example .env        # set MONGO_URI (Atlas or local MongoDB), JWT_SECRET, GOOGLE_* for email
npm install
npm run seed                # demo users, shelters, stock and 60 households
npm run dev

# Frontend (port 5173)
cd ../frontend
cp .env.example .env        # VITE_API_URL=http://localhost:5001/api
npm install
npm run dev
```

## Project structure

```
backend/    Express API: models, routes, auth + email OTP, Socket.IO, seed
frontend/   React SPA: 6 pages, Redux slices, offline queue, Leaflet map
human/      Pitch script, architecture, code walkthrough, runbook, handoff notes
render.yaml Render Blueprint (frontend build + API + realtime on one service)
```

Judges and teammates: start with [`human/01-pitch-and-demo.md`](human/01-pitch-and-demo.md)
for the 90-second pitch and demo script, and
[`human/02-architecture.md`](human/02-architecture.md) for how it all fits together.
