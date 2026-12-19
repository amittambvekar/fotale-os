# delumé OS

Studio management app for **delumé** (luxury studio) and **Photoplus** (daily photo services) — one business, two outlets.

Quotes, orders with stages, shoot calendar, counter sales, payments, expenses and a monthly P&L, for delumé Studios, Weddings, Films, Commercial and Creative.

## Stack
- `frontend/` — React + Vite, served by nginx (proxies `/api` to the backend)
- `backend/` — FastAPI + MongoDB (Motor)
- `docker-compose.yml` — frontend, backend, MongoDB with a persistent volume

## Deploy on Coolify
1. New resource → Docker Compose → this repository, branch `main`.
2. Environment variables: `JWT_SECRET`, `OWNER_NAME`, `OWNER_MOBILE`, `OWNER_PASSWORD` (see `.env.example`).
3. Domain on the **frontend** service: `https://app.delume.in` (port 80).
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

## Two outlets
- Every catalog item, order, booking, enquiry and payment belongs to one outlet (`delume` or `photoplus`); orders can't mix outlets.
- Separate invoice series (DL-…, PP-…), invoice branding, address, UPI and staff discount limit per outlet (Settings → Outlets).
- Customers are shared; Photoplus counter can pass a shoot lead to delumé.
- Each outlet keeps its own expenses and P&L; the owner also sees them side by side and consolidated.
- Staff work at exactly one outlet. A "Central purchase" role sees only Purchases.

## Central purchasing
- Vendors, purchase orders, purchase bills (with GST), vendor payments and payables ageing — shared by both outlets.
- Bill lines are either **stock** (into central stock at average cost) or **expense** (charged straight to the chosen outlet).
- Stock reaches an outlet's P&L only when it is sent there ("Material consumed"), so nothing is counted twice.
- Old shared expenses are split once by the old shared-cost percentage when this version first starts.
- Catalog items used on past orders can only be archived; unused items can be deleted.

## Day closing and WhatsApp bills
- Day closing (per outlet): opening cash (yesterday's count) + cash sales + cash in − cash out − cash expenses = expected cash; count notes, record short/excess with a note, check UPI. A closed day accepts no more sales or cash entries until the owner reopens it.
- Every order has a private bill link (`/b/<token>`, no login). "Send bill on WhatsApp" opens WhatsApp to the customer with the bill summary and that link.
