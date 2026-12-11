"""Fotale OS API — FastAPI + MongoDB."""
import os
import re
import uuid
from datetime import datetime, timedelta, timezone, date
from typing import Any, List, Optional

import bcrypt
import jwt
from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field

from seed import DEFAULT_SETTINGS, EXPENSE_CATEGORIES, catalog

MONGO_URL = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.environ.get("DB_NAME", "fotale")
JWT_SECRET = os.environ.get("JWT_SECRET", "change-me")
OWNER_MOBILE = os.environ.get("OWNER_MOBILE", "9999999999")
OWNER_PASSWORD = os.environ.get("OWNER_PASSWORD", "fotale123")
OWNER_NAME = os.environ.get("OWNER_NAME", "Owner")

app = FastAPI(title="Fotale OS API")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

client: Any = None
db: Any = None

ROLES = ["owner", "frontdesk", "photographer", "editor"]
STAFF_MONEY = ["owner", "frontdesk"]
STAGES = ["quoted", "booked", "shoot_done", "selection", "editing", "design", "approval",
          "production", "ready", "delivered", "closed", "cancelled"]
NEEDS_BALANCE_CLEARED = {"production", "ready", "delivered", "closed"}
MONEY_FIELDS = {"total", "paid", "balance", "discount", "subtotal"}


# ---------- helpers ----------
def now():
    return datetime.now(timezone.utc).isoformat()


def today():
    return datetime.now(timezone.utc).date().isoformat()


def new_id():
    return uuid.uuid4().hex


def clean(doc):
    if doc is None:
        return None
    doc.pop("_id", None)
    doc.pop("password_hash", None)
    return doc


async def find_all(coll, q=None, sort=None, limit=1000):
    cur = db[coll].find(q or {})
    if sort:
        cur = cur.sort(*sort)
    return [clean(d) async for d in cur.limit(limit)]


async def get_or_404(coll, id_):
    doc = await db[coll].find_one({"id": id_})
    if not doc:
        raise HTTPException(404, f"{coll[:-1]} not found")
    return clean(doc)


async def settings():
    s = await db.settings.find_one({"id": "settings"})
    return {**DEFAULT_SETTINGS, **(clean(s) or {})}


# ---------- auth ----------
bearer = HTTPBearer(auto_error=False)


def hash_pw(p):
    return bcrypt.hashpw(p.encode(), bcrypt.gensalt()).decode()


def check_pw(p, h):
    try:
        return bcrypt.checkpw(p.encode(), h.encode())
    except Exception:
        return False


def make_token(user):
    payload = {"sub": user["id"], "role": user["role"], "exp": datetime.now(timezone.utc) + timedelta(days=30)}
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")


async def current_user(cred: HTTPAuthorizationCredentials = Depends(bearer)):
    if not cred:
        raise HTTPException(401, "Not logged in")
    try:
        data = jwt.decode(cred.credentials, JWT_SECRET, algorithms=["HS256"])
    except Exception:
        raise HTTPException(401, "Session expired, please log in again")
    user = await db.users.find_one({"id": data["sub"], "active": True})
    if not user:
        raise HTTPException(401, "User not found")
    return clean(user)


def roles(*allowed):
    async def dep(user=Depends(current_user)):
        if user["role"] not in allowed:
            raise HTTPException(403, "You don't have access to this")
        return user
    return dep


def strip_money(order, user):
    if user["role"] in STAFF_MONEY:
        return order
    o = {k: v for k, v in order.items() if k not in MONEY_FIELDS}
    o["items"] = [{k: v for k, v in i.items() if k not in ("price", "amount")} for i in order.get("items", [])]
    return o


# ---------- startup ----------
@app.on_event("startup")
async def startup():
    global client, db
    if db is None:
        client = AsyncIOMotorClient(MONGO_URL)
        db = client[DB_NAME]
    await seed_db()


async def seed_db():
    if not await db.users.find_one({"role": "owner"}):
        await db.users.insert_one({"id": new_id(), "name": OWNER_NAME, "mobile": OWNER_MOBILE,
                                   "password_hash": hash_pw(OWNER_PASSWORD), "role": "owner",
                                   "active": True, "created_at": now()})
    if not await db.catalog.find_one({}):
        for it in catalog():
            await db.catalog.insert_one({"id": new_id(), **it, "created_at": now()})
    if not await db.expense_categories.find_one({}):
        for c in EXPENSE_CATEGORIES:
            await db.expense_categories.insert_one({"id": new_id(), **c})
    if not await db.settings.find_one({"id": "settings"}):
        await db.settings.insert_one({"id": "settings", **DEFAULT_SETTINGS})
    if not await db.counters.find_one({"id": "order"}):
        await db.counters.insert_one({"id": "order", "seq": 0})


async def next_order_no():
    c = await db.counters.find_one_and_update({"id": "order"}, {"$inc": {"seq": 1}}, return_document=True)
    seq = c["seq"] if c else 1
    return f"FT-{seq:04d}"


@app.get("/api/health")
async def health():
    return {"ok": True}


# ---------- auth routes ----------
class LoginIn(BaseModel):
    mobile: str
    password: str


@app.post("/api/auth/login")
async def login(body: LoginIn):
    user = await db.users.find_one({"mobile": body.mobile.strip(), "active": True})
    if not user or not check_pw(body.password, user.get("password_hash", "")):
        raise HTTPException(401, "Wrong mobile number or password")
    return {"token": make_token(user), "user": clean(user)}


@app.get("/api/auth/me")
async def me(user=Depends(current_user)):
    return user


class PasswordIn(BaseModel):
    old_password: str
    new_password: str


@app.post("/api/auth/password")
async def change_password(body: PasswordIn, user=Depends(current_user)):
    full = await db.users.find_one({"id": user["id"]})
    if not check_pw(body.old_password, full["password_hash"]):
        raise HTTPException(400, "Current password is wrong")
    if len(body.new_password) < 6:
        raise HTTPException(400, "New password must be at least 6 characters")
    await db.users.update_one({"id": user["id"]}, {"$set": {"password_hash": hash_pw(body.new_password)}})
    return {"ok": True}


# ---------- users ----------
class UserIn(BaseModel):
    name: str
    mobile: str
    role: str
    password: Optional[str] = None
    active: bool = True


@app.get("/api/users")
async def list_users(user=Depends(current_user)):
    users = await find_all("users", sort=("name", 1))
    if user["role"] != "owner":
        users = [{"id": u["id"], "name": u["name"], "role": u["role"]} for u in users if u.get("active")]
    return users


@app.post("/api/users")
async def create_user(body: UserIn, user=Depends(roles("owner"))):
    if body.role not in ROLES:
        raise HTTPException(400, "Invalid role")
    if await db.users.find_one({"mobile": body.mobile}):
        raise HTTPException(400, "A user with this mobile already exists")
    if not body.password or len(body.password) < 6:
        raise HTTPException(400, "Password must be at least 6 characters")
    doc = {"id": new_id(), "name": body.name, "mobile": body.mobile, "role": body.role, "active": body.active,
           "password_hash": hash_pw(body.password), "created_at": now()}
    await db.users.insert_one(doc)
    return clean(doc)


@app.put("/api/users/{uid}")
async def update_user(uid: str, body: UserIn, user=Depends(roles("owner"))):
    upd = {"name": body.name, "mobile": body.mobile, "role": body.role, "active": body.active}
    if body.password:
        upd["password_hash"] = hash_pw(body.password)
    await db.users.update_one({"id": uid}, {"$set": upd})
    return await get_or_404("users", uid)


# ---------- settings ----------
@app.get("/api/settings")
async def get_settings(user=Depends(current_user)):
    return await settings()


@app.put("/api/settings")
async def put_settings(body: dict, user=Depends(roles("owner"))):
    body = {k: v for k, v in body.items() if k in DEFAULT_SETTINGS}
    await db.settings.update_one({"id": "settings"}, {"$set": body}, upsert=True)
    return await settings()


# ---------- catalog ----------
class Variant(BaseModel):
    name: str
    price: float = 0
    cost: float = 0
    urgent_price: Optional[float] = None
    slabs: List[dict] = []
    entitlements: List[dict] = []


class CatalogIn(BaseModel):
    name: str
    category: str
    line_type: str = "product"
    vertical: str = "Fotale Studios"
    unit: str = "piece"
    price_type: str = "fixed"
    variants: List[Variant]
    active: bool = True


@app.get("/api/catalog")
async def list_catalog(user=Depends(current_user)):
    return await find_all("catalog", sort=("category", 1))


@app.post("/api/catalog")
async def create_catalog(body: CatalogIn, user=Depends(roles("owner"))):
    doc = {"id": new_id(), **body.model_dump(), "created_at": now()}
    await db.catalog.insert_one(doc)
    return clean(doc)


@app.put("/api/catalog/{cid}")
async def update_catalog(cid: str, body: CatalogIn, user=Depends(roles("owner"))):
    await db.catalog.update_one({"id": cid}, {"$set": body.model_dump()})
    return await get_or_404("catalog", cid)


@app.delete("/api/catalog/{cid}")
async def delete_catalog(cid: str, user=Depends(roles("owner"))):
    await db.catalog.update_one({"id": cid}, {"$set": {"active": False}})
    return {"ok": True}


# ---------- customers ----------
class CustomerIn(BaseModel):
    name: str
    mobile: str = ""
    email: str = ""
    city: str = ""
    source: str = ""
    occasions: List[dict] = []
    notes: str = ""


@app.get("/api/customers")
async def list_customers(q: str = "", user=Depends(roles(*STAFF_MONEY))):
    query = {}
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        query = {"$or": [{"name": rx}, {"mobile": rx}]}
    return await find_all("customers", query, sort=("created_at", -1), limit=500)


@app.get("/api/customers/{cid}")
async def get_customer(cid: str, user=Depends(roles(*STAFF_MONEY))):
    c = await get_or_404("customers", cid)
    c["orders"] = await find_all("orders", {"customer_id": cid}, sort=("created_at", -1))
    return c


@app.post("/api/customers")
async def create_customer(body: CustomerIn, user=Depends(roles(*STAFF_MONEY))):
    if body.mobile:
        existing = await db.customers.find_one({"mobile": body.mobile})
        if existing:
            return clean(existing)
    doc = {"id": new_id(), **body.model_dump(), "created_at": now()}
    await db.customers.insert_one(doc)
    return clean(doc)


@app.put("/api/customers/{cid}")
async def update_customer(cid: str, body: CustomerIn, user=Depends(roles(*STAFF_MONEY))):
    await db.customers.update_one({"id": cid}, {"$set": body.model_dump()})
    return await get_or_404("customers", cid)


# ---------- enquiries ----------
class EnquiryIn(BaseModel):
    name: str
    mobile: str = ""
    source: str = ""
    interest: str = ""
    vertical: str = "Fotale Studios"
    event_date: str = ""
    budget: float = 0
    status: str = "new"
    follow_up_date: str = ""
    notes: str = ""
    lost_reason: str = ""


@app.get("/api/enquiries")
async def list_enquiries(status: str = "", user=Depends(roles(*STAFF_MONEY))):
    q = {"status": status} if status else {}
    return await find_all("enquiries", q, sort=("created_at", -1), limit=500)


@app.post("/api/enquiries")
async def create_enquiry(body: EnquiryIn, user=Depends(roles(*STAFF_MONEY))):
    doc = {"id": new_id(), **body.model_dump(), "created_by": user["id"], "created_at": now()}
    await db.enquiries.insert_one(doc)
    return clean(doc)


@app.put("/api/enquiries/{eid}")
async def update_enquiry(eid: str, body: EnquiryIn, user=Depends(roles(*STAFF_MONEY))):
    await db.enquiries.update_one({"id": eid}, {"$set": body.model_dump()})
    return await get_or_404("enquiries", eid)


@app.post("/api/enquiries/{eid}/convert")
async def convert_enquiry(eid: str, user=Depends(roles(*STAFF_MONEY))):
    e = await get_or_404("enquiries", eid)
    cust = await db.customers.find_one({"mobile": e["mobile"]}) if e.get("mobile") else None
    if not cust:
        cust = {"id": new_id(), "name": e["name"], "mobile": e.get("mobile", ""), "email": "", "city": "",
                "source": e.get("source", ""), "occasions": [], "notes": e.get("notes", ""), "created_at": now()}
        await db.customers.insert_one(cust)
    await db.enquiries.update_one({"id": eid}, {"$set": {"status": "converted", "customer_id": cust["id"]}})
    return {"customer_id": cust["id"], "enquiry": await get_or_404("enquiries", eid)}


# ---------- orders ----------
class OrderItem(BaseModel):
    item_id: str = ""
    name: str
    variant: str = ""
    line_type: str = "product"
    category: str = ""
    qty: float = 1
    price: float = 0
    urgent: bool = False
    included: float = 0
    used: float = 0
    note: str = ""


class OrderIn(BaseModel):
    customer_id: str
    vertical: str = "Fotale Studios"
    items: List[OrderItem]
    discount: float = 0
    event_date: str = ""
    due_date: str = ""
    notes: str = ""
    links: dict = {}
    stage: str = "quoted"
    counter: bool = False
    payment_mode: str = "cash"


def totals(items, discount):
    sub = 0.0
    for i in items:
        i["amount"] = round(float(i["qty"]) * float(i["price"]), 2)
        sub += i["amount"]
    total = max(round(sub - float(discount or 0), 2), 0)
    return round(sub, 2), total


@app.get("/api/orders")
async def list_orders(stage: str = "", customer_id: str = "", q: str = "", user=Depends(current_user)):
    query: dict = {}
    if stage == "active":
        query["stage"] = {"$nin": ["quoted", "closed", "cancelled", "delivered"]}
    elif stage:
        query["stage"] = stage
    if customer_id:
        query["customer_id"] = customer_id
    if q:
        rx = {"$regex": re.escape(q), "$options": "i"}
        query["$or"] = [{"order_no": rx}, {"customer_name": rx}, {"customer_mobile": rx}]
    orders = await find_all("orders", query, sort=("created_at", -1), limit=500)
    return [strip_money(o, user) for o in orders]


@app.get("/api/orders/{oid}")
async def get_order(oid: str, user=Depends(current_user)):
    o = await get_or_404("orders", oid)
    o["payments"] = await find_all("payments", {"order_id": oid}, sort=("created_at", 1)) \
        if user["role"] in STAFF_MONEY else []
    o["bookings"] = await find_all("bookings", {"order_id": oid}, sort=("date", 1))
    o["expenses"] = await find_all("expenses", {"order_id": oid}) if user["role"] == "owner" else []
    return strip_money(o, user)


@app.post("/api/orders")
async def create_order(body: OrderIn, user=Depends(roles(*STAFF_MONEY))):
    cust = await get_or_404("customers", body.customer_id)
    items = [i.model_dump() for i in body.items]
    if not items:
        raise HTTPException(400, "Add at least one item")
    subtotal, total = totals(items, body.discount)
    stage = "delivered" if body.counter else (body.stage if body.stage in STAGES else "quoted")
    doc = {
        "id": new_id(), "order_no": await next_order_no(), "customer_id": cust["id"],
        "customer_name": cust["name"], "customer_mobile": cust.get("mobile", ""),
        "vertical": body.vertical, "items": items, "discount": body.discount, "subtotal": subtotal,
        "total": total, "paid": 0.0, "balance": total, "stage": stage, "counter": body.counter,
        "stage_history": [{"stage": stage, "at": now(), "by": user["name"]}],
        "event_date": body.event_date, "due_date": body.due_date, "notes": body.notes, "links": body.links,
        "created_by": user["id"], "created_at": now(), "order_date": today(),
    }
    await db.orders.insert_one(doc)
    if body.counter and total > 0:
        await add_payment_internal(doc["id"], total, body.payment_mode, "full", "Counter sale", user)
    return await get_order(doc["id"], user)


@app.put("/api/orders/{oid}")
async def update_order(oid: str, body: OrderIn, user=Depends(roles(*STAFF_MONEY))):
    o = await get_or_404("orders", oid)
    items = [i.model_dump() for i in body.items]
    subtotal, total = totals(items, body.discount)
    s = await settings()
    if user["role"] != "owner" and subtotal > 0 and body.discount > subtotal * 0.10:
        raise HTTPException(403, "Discount above 10% needs owner approval")
    await db.orders.update_one({"id": oid}, {"$set": {
        "vertical": body.vertical, "items": items, "discount": body.discount, "subtotal": subtotal,
        "total": total, "balance": round(total - o["paid"], 2), "event_date": body.event_date,
        "due_date": body.due_date, "notes": body.notes, "links": body.links}})
    return await get_order(oid, user)


class StageIn(BaseModel):
    stage: str
    override: bool = False


@app.post("/api/orders/{oid}/stage")
async def move_stage(oid: str, body: StageIn, user=Depends(current_user)):
    if body.stage not in STAGES:
        raise HTTPException(400, "Unknown stage")
    o = await get_or_404("orders", oid)
    s = await settings()
    is_owner = user["role"] == "owner"
    if body.stage in ("cancelled",) and user["role"] not in STAFF_MONEY:
        raise HTTPException(403, "Only front desk or owner can cancel")
    if body.stage == "booked" and o["stage"] == "quoted":
        need = o["total"] * float(s["advance_pct"]) / 100
        if o["paid"] + 0.01 < need and not (is_owner and body.override):
            raise HTTPException(400, f"Advance of ₹{need:,.0f} ({s['advance_pct']}%) needed before booking. "
                                     f"Received ₹{o['paid']:,.0f}.")
    if body.stage in NEEDS_BALANCE_CLEARED and o["balance"] > 0.01 and not (is_owner and body.override):
        raise HTTPException(400, f"Balance of ₹{o['balance']:,.0f} must be paid before {body.stage}. "
                                 "Owner can override.")
    hist = o.get("stage_history", []) + [{"stage": body.stage, "at": now(), "by": user["name"],
                                          "override": body.override}]
    await db.orders.update_one({"id": oid}, {"$set": {"stage": body.stage, "stage_history": hist}})
    return await get_order(oid, user)


# ---------- payments ----------
class PaymentIn(BaseModel):
    order_id: str
    amount: float
    mode: str = "cash"
    type: str = "part"
    note: str = ""
    date: str = ""


async def add_payment_internal(order_id, amount, mode, ptype, note, user, pdate=""):
    o = await get_or_404("orders", order_id)
    count = await db.payments.count_documents({})
    doc = {"id": new_id(), "receipt_no": f"RC-{count + 1:05d}", "order_id": order_id,
           "order_no": o["order_no"], "customer_id": o["customer_id"], "customer_name": o["customer_name"],
           "amount": round(amount, 2), "mode": mode, "type": ptype, "note": note,
           "date": pdate or today(), "by": user["name"], "created_at": now()}
    await db.payments.insert_one(doc)
    paid = round(o["paid"] + amount, 2)
    await db.orders.update_one({"id": order_id}, {"$set": {"paid": paid, "balance": round(o["total"] - paid, 2)}})
    return clean(doc)


@app.post("/api/payments")
async def add_payment(body: PaymentIn, user=Depends(roles(*STAFF_MONEY))):
    if body.amount <= 0:
        raise HTTPException(400, "Amount must be more than zero")
    return await add_payment_internal(body.order_id, body.amount, body.mode, body.type, body.note, user, body.date)


@app.get("/api/payments")
async def list_payments(start: str = "", end: str = "", user=Depends(roles(*STAFF_MONEY))):
    q = {}
    if start or end:
        q["date"] = {k: v for k, v in (("$gte", start), ("$lte", end)) if v}
    return await find_all("payments", q, sort=("created_at", -1), limit=1000)


@app.delete("/api/payments/{pid}")
async def delete_payment(pid: str, user=Depends(roles("owner"))):
    p = await get_or_404("payments", pid)
    o = await get_or_404("orders", p["order_id"])
    paid = round(o["paid"] - p["amount"], 2)
    await db.orders.update_one({"id": o["id"]}, {"$set": {"paid": paid, "balance": round(o["total"] - paid, 2)}})
    await db.payments.delete_one({"id": pid})
    return {"ok": True}


# ---------- bookings ----------
class BookingIn(BaseModel):
    order_id: str = ""
    title: str = ""
    date: str
    start: str = "10:00"
    end: str = "12:00"
    location: str = "Studio"
    crew: List[str] = []
    notes: str = ""


async def check_clash(body, exclude=None):
    q = {"date": body.date, "crew": {"$in": body.crew}} if body.crew else None
    if not q:
        return
    async for b in db.bookings.find(q):
        if exclude and b["id"] == exclude:
            continue
        if body.start < b["end"] and b["start"] < body.end:
            raise HTTPException(400, f"Crew clash: already booked {b['start']}–{b['end']} for "
                                     f"{b.get('title') or 'another shoot'}")


@app.get("/api/bookings")
async def list_bookings(start: str = "", end: str = "", mine: bool = False, user=Depends(current_user)):
    q: dict = {}
    if start or end:
        q["date"] = {k: v for k, v in (("$gte", start), ("$lte", end)) if v}
    if mine or user["role"] in ("photographer", "editor"):
        q["crew"] = user["id"]
    return await find_all("bookings", q, sort=("date", 1), limit=1000)


@app.post("/api/bookings")
async def create_booking(body: BookingIn, user=Depends(roles(*STAFF_MONEY))):
    await check_clash(body)
    title = body.title
    if body.order_id and not title:
        o = await get_or_404("orders", body.order_id)
        title = f"{o['order_no']} · {o['customer_name']}"
    doc = {"id": new_id(), **body.model_dump(), "title": title, "created_at": now()}
    await db.bookings.insert_one(doc)
    return clean(doc)


@app.put("/api/bookings/{bid}")
async def update_booking(bid: str, body: BookingIn, user=Depends(roles(*STAFF_MONEY))):
    await check_clash(body, exclude=bid)
    await db.bookings.update_one({"id": bid}, {"$set": body.model_dump()})
    return await get_or_404("bookings", bid)


@app.delete("/api/bookings/{bid}")
async def delete_booking(bid: str, user=Depends(roles(*STAFF_MONEY))):
    await db.bookings.delete_one({"id": bid})
    return {"ok": True}


# ---------- expenses ----------
class ExpenseIn(BaseModel):
    date: str = ""
    category: str
    amount: float
    mode: str = "cash"
    vendor: str = ""
    order_id: str = ""
    vertical: str = "Fotale Studios"
    note: str = ""


@app.get("/api/expense-categories")
async def expense_categories(user=Depends(roles(*STAFF_MONEY))):
    return await find_all("expense_categories", sort=("group", 1))


@app.get("/api/expenses")
async def list_expenses(start: str = "", end: str = "", user=Depends(roles(*STAFF_MONEY))):
    q = {}
    if start or end:
        q["date"] = {k: v for k, v in (("$gte", start), ("$lte", end)) if v}
    return await find_all("expenses", q, sort=("date", -1), limit=1000)


@app.post("/api/expenses")
async def create_expense(body: ExpenseIn, user=Depends(roles(*STAFF_MONEY))):
    cat = await db.expense_categories.find_one({"name": body.category})
    doc = {"id": new_id(), **body.model_dump(), "date": body.date or today(),
           "group": (cat or {}).get("group", "operating"), "by": user["name"], "created_at": now()}
    await db.expenses.insert_one(doc)
    return clean(doc)


@app.delete("/api/expenses/{xid}")
async def delete_expense(xid: str, user=Depends(roles("owner"))):
    await db.expenses.delete_one({"id": xid})
    return {"ok": True}


# ---------- dashboard / P&L ----------
def month_range(month: str):
    if month:
        y, m = map(int, month.split("-"))
    else:
        d = datetime.now(timezone.utc).date()
        y, m = d.year, d.month
    start = date(y, m, 1)
    end = date(y + (m == 12), (m % 12) + 1, 1) - timedelta(days=1)
    return start.isoformat(), end.isoformat()


@app.get("/api/dashboard")
async def dashboard(month: str = "", user=Depends(roles(*STAFF_MONEY))):
    start, end = month_range(month)
    t = today()
    sold = await find_all("orders", {"order_date": {"$gte": start, "$lte": end},
                                     "stage": {"$nin": ["quoted", "cancelled"]}})
    payments = await find_all("payments", {"date": {"$gte": start, "$lte": end}})
    active = await find_all("orders", {"stage": {"$nin": ["quoted", "cancelled"]}, "balance": {"$gt": 0}})
    open_orders = await find_all("orders", {"stage": {"$nin": ["quoted", "cancelled", "delivered", "closed"]}})
    overdue = [o for o in open_orders if o.get("due_date") and o["due_date"] < t]
    todays = await find_all("bookings", {"date": t}, sort=("start", 1))
    enq_open = await db.enquiries.count_documents({"status": {"$in": ["new", "follow_up"]}})
    follow_ups = await find_all("enquiries", {"status": {"$in": ["new", "follow_up"]},
                                              "follow_up_date": {"$lte": t, "$ne": ""}})
    quotes_open = await db.orders.count_documents({"stage": "quoted"})
    stage_counts: dict = {}
    for o in open_orders:
        stage_counts[o["stage"]] = stage_counts.get(o["stage"], 0) + 1
    data = {
        "month": start[:7], "sales": round(sum(o["total"] for o in sold), 2), "orders_count": len(sold),
        "collected": round(sum(p["amount"] for p in payments), 2),
        "pending_dues": round(sum(o["balance"] for o in active), 2), "dues_count": len(active),
        "overdue": overdue[:20], "today_bookings": todays, "open_enquiries": enq_open,
        "follow_ups_due": follow_ups[:20], "open_quotes": quotes_open, "stage_counts": stage_counts,
    }
    if user["role"] == "owner":
        data["pnl"] = await pnl_data(start, end)
    return data


async def pnl_data(start, end):
    s = await settings()
    sold = await find_all("orders", {"order_date": {"$gte": start, "$lte": end},
                                     "stage": {"$nin": ["quoted", "cancelled"]}})
    expenses = await find_all("expenses", {"date": {"$gte": start, "$lte": end}})
    gross_sales = sum(o["total"] for o in sold)
    gst_factor = (1 + float(s["gst_rate"]) / 100) if s.get("gst_registered") else 1
    revenue = gross_sales / gst_factor
    by_type: dict = {}
    by_vertical: dict = {}
    by_category: dict = {}
    for o in sold:
        ratio = (o["total"] / o["subtotal"]) if o.get("subtotal") else 1
        for i in o["items"]:
            amt = i.get("amount", 0) * ratio / gst_factor
            by_type[i.get("line_type", "product")] = by_type.get(i.get("line_type", "product"), 0) + amt
            by_category[i.get("category") or "Other"] = by_category.get(i.get("category") or "Other", 0) + amt
        by_vertical[o.get("vertical", "Fotale Studios")] = by_vertical.get(o.get("vertical", "Fotale Studios"), 0) \
            + o["total"] / gst_factor
    direct = [e for e in expenses if e.get("group") == "direct"]
    operating = [e for e in expenses if e.get("group") != "direct"]
    direct_total = sum(e["amount"] for e in direct)
    op_total = sum(e["amount"] for e in operating)
    by_exp: dict = {}
    for e in expenses:
        by_exp[e["category"]] = by_exp.get(e["category"], 0) + e["amount"]
    gross = revenue - direct_total
    net = gross - op_total
    r = lambda x: round(x, 2)
    return {
        "start": start, "end": end, "gross_sales": r(gross_sales), "gst": r(gross_sales - revenue),
        "revenue": r(revenue), "direct_costs": r(direct_total), "gross_profit": r(gross),
        "gross_margin": r(gross / revenue * 100) if revenue else 0, "operating_expenses": r(op_total),
        "net_profit": r(net), "net_margin": r(net / revenue * 100) if revenue else 0,
        "revenue_by_type": {k: r(v) for k, v in by_type.items()},
        "revenue_by_vertical": {k: r(v) for k, v in by_vertical.items()},
        "revenue_by_category": {k: r(v) for k, v in sorted(by_category.items(), key=lambda x: -x[1])},
        "expenses_by_category": {k: r(v) for k, v in sorted(by_exp.items(), key=lambda x: -x[1])},
    }


@app.get("/api/pnl")
async def pnl(month: str = "", user=Depends(roles("owner"))):
    start, end = month_range(month)
    return await pnl_data(start, end)


@app.get("/api/reports/order-profit")
async def order_profit(month: str = "", user=Depends(roles("owner"))):
    start, end = month_range(month)
    orders = await find_all("orders", {"order_date": {"$gte": start, "$lte": end},
                                       "stage": {"$nin": ["quoted", "cancelled"]}})
    out = []
    for o in orders:
        costs = sum([e["amount"] async for e in db.expenses.find({"order_id": o["id"]})])
        out.append({"id": o["id"], "order_no": o["order_no"], "customer_name": o["customer_name"],
                    "vertical": o.get("vertical"), "total": o["total"], "costs": round(costs, 2),
                    "profit": round(o["total"] - costs, 2)})
    return sorted(out, key=lambda x: -x["profit"])
