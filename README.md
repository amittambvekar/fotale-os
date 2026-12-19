# delumé OS

Studio management app for **delumé** — *Life, painted in light.*

Quotes, orders with stages, shoot calendar, counter sales, payments, expenses and a monthly P&L, for delumé Studios, Weddings, Films, Commercial and Creative.

## Stack
- `frontend/` — React + Vite, served by nginx (proxies `/api` to the backend)
- `backend/` — FastAPI + MongoDB (Motor)
- `docker-compose.yml` — frontend, backend, MongoDB with a persistent volume

## Deploy on Coolify
1. New resource → Docker Compose → this repository, branch `main`.
2. Environment variables: `JWT_SECRET`, `OWNER_NAME`, `OWNER_MOBILE`, `OWNER_PASSWORD` (see `.env.example`).
3. Domain on the **frontend** service: `https://app.folate.tech` (port 80).
4. Deploy. The owner account and the catalog (from the rate card) are created on first start.

Log in with `OWNER_MOBILE` / `OWNER_PASSWORD`, then change the password in Settings.

## Run locally
```
docker compose up --build
```
or backend `uvicorn main:app --reload` (needs MongoDB) and frontend `npm run dev`.

## Business rules built in
- Booking needs the advance % set in Settings (owner can override).
- Production, ready and delivery need the balance cleared (owner can override).
- Crew double-booking is blocked on the calendar.
- 4x6 mobile prints: ₹30 each, ₹25 each from 51; urgent rate as a toggle.
- Discounts above 10% need the owner.
