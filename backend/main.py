"""Studio OS API for delumé and Photoplus — FastAPI + MongoDB."""
import os
import re
import uuid
from datetime import datetime, timedelta, timezone, date
from typing import Any, List, Optional

import bcrypt
import jwt
from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel

from seed import DEFAULT_BRANDS, DEFAULT_SETTINGS, EXPENSE_CATEGORIES, brand_for, catalog

MONGO_URL = os.environ.get("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.environ.get("DB_NAME", "delume")
JWT_SECRET = os.environ.get("JWT_SECRET", "change-me")
OWNER_MOBILE = os.environ.get("OWNER_MOBILE", "9999999999")
OWNER_PASSWORD = os.environ.get("OWNER_PASSWORD", "delume123")
OWNER_NAME = os.environ.get("OWNER_NAME", "Owner")

app = FastAPI(title="Studio OS API")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

client: Any = None
db: Any = None

BRAND_IDS = [b["id"] for b in DEFAULT_BRANDS]
ROLES = ["owner", "frontdesk", "photographer", "editor", "purchase"]
OUTLET_ROLES = ["frontdesk", "photographer", "editor"]  # each works at exactly one outlet
OPS = ["owner", "frontdesk", "photographer", "editor"]  # everyone who works with orders
STAFF_MONEY = ["owner", "frontdesk"]
STAGES = ["quoted", "booked", "shoot_done", "selection", "editing", "design", "approval",
          "production", "ready", "delivered", "closed", "cancelled"]
NEEDS_BALANCE_CLEARED = {"production", "ready", "delivered", "closed"}
MONEY_FIELDS = {"total", "paid", "balance", "discount", "subtotal"}
BRAND_EDITABLE = {"name", "tagline", "descriptor", "address", "phone", "upi_id", "discount_limit_pct", "logo"}
MAX_LOGO_CHARS = 700_000  # ~500 KB image as a data URL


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


async def get_brand(bid):
    b = await db.brands.find_one({"id": bid})
    if not b:
        raise HTTPException(400, "Unknown brand")
    return clean(b)


def date_range(start, end):
    return {k: v for k, v in (("$gte", start), ("$lte", end)) if v}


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
    return with_brands(clean(user))


def with_brands(u):
    if u["role"] in ("owner", "purchase"):
        u["brands"] = list(BRAND_IDS)
    else:
        u["brands"] = [b for b in (u.get("brands") or []) if b in BRAND_IDS][:1] or ["delume"]
    return u


def roles(*allowed):
    async def dep(user=Depends(current_user)):
        if user["role"] not in allowed:
            raise HTTPException(403, "You don't have access to this")
        return user
    return dep


def brand_scope(user, brand):
    """Brands this request may see: one brand, or all the user's brands for 'all' / empty."""
    if brand and brand != "all":
        if brand not in user["brands"]:
            raise HTTPException(403, "You don't have access to this outlet")
        return [brand]
    return user["brands"]


def check_brand_access(user, brand):
    if brand not in user["brands"]:
        raise HTTPException(403, "You don't have access to this outlet")


def strip_money(order, user):
    if user["role"] in STAFF_MONEY:
        return order
    o = {k: v for k, v in order.items() if k not in MONEY_FIELDS}
    o["items"] = [{k: v for k, v in i.items() if k not in ("price", "amount")} for i in order.get("items", [])]
    return o


# ---------- startup / migration ----------
@app.on_event("startup")
async def startup():
    global client, db
    if db is None:
        client = AsyncIOMotorClient(MONGO_URL)
        db = client[DB_NAME]
    await seed_db()
    await migrate()


async def seed_db():
    if not await db.users.find_one({"role": "owner"}):
        await db.users.insert_one({"id": new_id(), "name": OWNER_NAME, "mobile": OWNER_MOBILE,
                                   "password_hash": hash_pw(OWNER_PASSWORD), "role": "owner",
                                   "brands": list(BRAND_IDS), "active": True, "created_at": now()})
    for b in DEFAULT_BRANDS:
        if not await db.brands.find_one({"id": b["id"]}):
            await db.brands.insert_one(dict(b))
    if not await db.catalog.find_one({}):
        for it in catalog():
            await db.catalog.insert_one({"id": new_id(), **it, "created_at": now()})
    if not await db.expense_categories.find_one({}):
        for c in EXPENSE_CATEGORIES:
            await db.expense_categories.insert_one({"id": new_id(), **c})
    if not await db.settings.find_one({"id": "settings"}):
        await db.settings.insert_one({"id": "settings", **DEFAULT_SETTINGS})
    for b in BRAND_IDS:
        if not await db.counters.find_one({"id": f"order_{b}"}):
            old = await db.counters.find_one({"id": "order"}) if b == "delume" else None
            await db.counters.insert_one({"id": f"order_{b}", "seq": old["seq"] if old else 0})


async def migrate():
    """Give records created before the brand split a brand."""
    async for it in db.catalog.find({"brand": {"$exists": False}}):
        b = brand_for(it.get("category", ""))
        upd = {"brand": b}
        if b == "photoplus":
            upd["vertical"] = "Photoplus"
        await db.catalog.update_one({"_id": it["_id"]}, {"$set": upd})
    for coll in ("orders", "bookings", "enquiries", "payments"):
        await db[coll].update_many({"brand": {"$exists": False}}, {"$set": {"brand": "delume"}})
    s = await settings()
    pct = float(s.get("shared_split_delume_pct", 50)) / 100
    await db.expenses.update_many({"brand": {"$exists": False}}, {"$set": {"brand": "shared"}})
    async for e in db.expenses.find({"brand": "shared"}):  # outlets now keep separate books
        for b, f in (("delume", pct), ("photoplus", 1 - pct)):
            if round(e["amount"] * f, 2) > 0:
                await db.expenses.insert_one({**{k: v for k, v in e.items() if k != "_id"}, "id": new_id(), "brand": b,
                                              "amount": round(e["amount"] * f, 2),
                                              "note": (e.get("note", "") + f" (split from shared {e['amount']:g})").strip()})
        await db.expenses.delete_one({"_id": e["_id"]})
    async for u in db.users.find({"role": {"$in": OUTLET_ROLES}}):
        b = [x for x in (u.get("brands") or []) if x in BRAND_IDS]
        if len(b) != 1:
            await db.users.update_one({"_id": u["_id"]}, {"$set": {"brands": b[:1] or ["delume"]}})
    async for o in db.orders.find({"share_token": {"$exists": False}}):
        await db.orders.update_one({"_id": o["_id"]}, {"$set": {"share_token": share_token()}})
    if not await db.expense_categories.find_one({"name": "Material consumed"}):
        await db.expense_categories.insert_one({"id": new_id(), "name": "Material consumed", "group": "direct"})


def share_token():
    return uuid.uuid4().hex[:16] + uuid.uuid4().hex[:8]


async def next_order_no(brand):
    b = await get_brand(brand)
    c = await db.counters.find_one_and_update({"id": f"order_{brand}"}, {"$inc": {"seq": 1}},
                                              upsert=True, return_document=True)
    seq = c["seq"] if c else 1
    return f"{b['prefix']}-{seq:04d}"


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
    return {"token": make_token(user), "user": with_brands(clean(user))}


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


# ---------- brands ----------
@app.get("/api/brands")
async def list_brands(user=Depends(current_user)):
    return await find_all("brands", {"id": {"$in": user["brands"]}}, sort=("order", 1))


@app.get("/api/public/brands")
async def public_brands():
    return [{"id": b["id"], "name": b["name"], "logo": b.get("logo", ""), "tagline": b.get("tagline", "")}
            for b in await find_all("brands", sort=("order", 1))]


@app.put("/api/brands/{bid}")
async def update_brand(bid: str, body: dict, user=Depends(roles("owner"))):
    await get_brand(bid)
    upd = {k: v for k, v in body.items() if k in BRAND_EDITABLE}
    if "logo" in upd:
        logo = upd["logo"] or ""
        if logo and (not logo.startswith("data:image/") or len(logo) > MAX_LOGO_CHARS):
            raise HTTPException(400, "Logo must be a PNG, JPG or SVG image under 500 KB")
    if "discount_limit_pct" in upd:
        upd["discount_limit_pct"] = float(upd["discount_limit_pct"] or 0)
    await db.brands.update_one({"id": bid}, {"$set": upd})
    return await get_brand(bid)


# ---------- users ----------
class UserIn(BaseModel):
    name: str
    mobile: str
    role: str
    password: Optional[str] = None
    active: bool = True
    brands: List[str] = []


@app.get("/api/users")
async def list_users(user=Depends(current_user)):
    users = [with_brands(u) for u in await find_all("users", sort=("name", 1))]
    if user["role"] != "owner":
        users = [{"id": u["id"], "name": u["name"], "role": u["role"], "brands": u["brands"]}
                 for u in users if u.get("active")]
    return users


def valid_brands(role, lst):
    if role in ("owner", "purchase"):
        return list(BRAND_IDS)
    b = [x for x in lst if x in BRAND_IDS]
    if len(b) != 1:
        raise HTTPException(400, "Each staff member works at exactly one outlet — choose one")
    return b


@app.post("/api/users")
async def create_user(body: UserIn, user=Depends(roles("owner"))):
    if body.role not in ROLES:
        raise HTTPException(400, "Invalid role")
    if await db.users.find_one({"mobile": body.mobile}):
        raise HTTPException(400, "A user with this mobile already exists")
    if not body.password or len(body.password) < 6:
        raise HTTPException(400, "Password must be at least 6 characters")
    doc = {"id": new_id(), "name": body.name, "mobile": body.mobile, "role": body.role, "active": body.active,
           "brands": valid_brands(body.role, body.brands), "password_hash": hash_pw(body.password), "created_at": now()}
    await db.users.insert_one(doc)
    return clean(doc)


@app.put("/api/users/{uid}")
async def update_user(uid: str, body: UserIn, user=Depends(roles("owner"))):
    if body.role not in ROLES:
        raise HTTPException(400, "Invalid role")
    upd = {"name": body.name, "mobile": body.mobile, "role": body.role, "active": body.active,
           "brands": valid_brands(body.role, body.brands)}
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
    brand: str = "delume"
    line_type: str = "product"
    vertical: str = ""
    unit: str = "piece"
    price_type: str = "fixed"
    variants: List[Variant]
    active: bool = True


async def catalog_doc(body: CatalogIn):
    b = await get_brand(body.brand)
    d = body.model_dump()
    if not d["vertical"] or d["vertical"] not in b.get("verticals", []):
        d["vertical"] = (b.get("verticals") or [b["name"]])[0]
    return d


async def item_used(cid):
    return await db.orders.count_documents({"items.item_id": cid}) > 0


@app.get("/api/catalog")
async def list_catalog(brand: str = "", archived: bool = False, user=Depends(roles(*OPS))):
    q: dict = {"brand": {"$in": brand_scope(user, brand)}}
    if not archived:
        q["active"] = True
    return await find_all("catalog", q, sort=("category", 1), limit=2000)


@app.post("/api/catalog")
async def create_catalog(body: CatalogIn, user=Depends(roles("owner"))):
    doc = {"id": new_id(), **(await catalog_doc(body)), "created_at": now()}
    await db.catalog.insert_one(doc)
    return clean(doc)


@app.put("/api/catalog/{cid}")
async def update_catalog(cid: str, body: CatalogIn, user=Depends(roles("owner"))):
    await get_or_404("catalog", cid)
    await db.catalog.update_one({"id": cid}, {"$set": await catalog_doc(body)})
    return await get_or_404("catalog", cid)


@app.post("/api/catalog/{cid}/archive")
async def archive_catalog(cid: str, user=Depends(roles("owner"))):
    await get_or_404("catalog", cid)
    await db.catalog.update_one({"id": cid}, {"$set": {"active": False, "archived_at": now()}})
    return {"ok": True}


@app.post("/api/catalog/{cid}/restore")
async def restore_catalog(cid: str, user=Depends(roles("owner"))):
    await get_or_404("catalog", cid)
    await db.catalog.update_one({"id": cid}, {"$set": {"active": True}, "$unset": {"archived_at": ""}})
    return {"ok": True}


@app.delete("/api/catalog/{cid}")
async def delete_catalog(cid: str, user=Depends(roles("owner"))):
    await get_or_404("catalog", cid)
    if await item_used(cid):
        raise HTTPException(409, "This item is on past orders, so it can't be deleted — archive it instead. "
                                 "Archived items stay on old invoices but can't be sold.")
    await db.catalog.delete_one({"id": cid})
    return {"ok": True, "deleted": True}


class DuplicateIn(BaseModel):
    brand: str


@app.post("/api/catalog/{cid}/duplicate")
async def duplicate_catalog(cid: str, body: DuplicateIn, user=Depends(roles("owner"))):
    src = await get_or_404("catalog", cid)
    b = await get_brand(body.brand)
    doc = {**src, "id": new_id(), "brand": b["id"], "active": True, "created_at": now()}
    doc.pop("archived_at", None)
    if doc.get("vertical") not in b.get("verticals", []):
        doc["vertical"] = (b.get("verticals") or [b["name"]])[0]
    if body.brand == src["brand"]:
        doc["name"] = src["name"] + " (copy)"
    await db.catalog.insert_one(doc)
    return clean(doc)


class BulkPriceIn(BaseModel):
    brand: str
    category: str = ""
    percent: float
    round_to: int = 1


@app.post("/api/catalog/bulk-price")
async def bulk_price(body: BulkPriceIn, user=Depends(roles("owner"))):
    await get_brand(body.brand)
    if body.percent == 0 or abs(body.percent) > 200:
        raise HTTPException(400, "Percent must be between -200 and 200, and not zero")
    q: dict = {"brand": body.brand, "active": True}
    if body.category:
        q["category"] = body.category
    step = max(int(body.round_to or 1), 1)
    f = 1 + body.percent / 100
    rnd = lambda x: round(round(x * f / step) * step, 2) if x else x
    changed = 0
    async for it in db.catalog.find(q):
        vs = []
        for v in it.get("variants", []):
            v = dict(v)
            v["price"] = rnd(v.get("price") or 0)
            if v.get("urgent_price"):
                v["urgent_price"] = rnd(v["urgent_price"])
            v["slabs"] = [{**s, "price": rnd(s.get("price") or 0)} for s in v.get("slabs") or []]
            vs.append(v)
        await db.catalog.update_one({"_id": it["_id"]}, {"$set": {"variants": vs}})
        changed += 1
    return {"ok": True, "items_updated": changed}


# ---------- customers (shared across brands) ----------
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
    c["orders"] = await find_all("orders", {"customer_id": cid, "brand": {"$in": user["brands"]}},
                                 sort=("created_at", -1))
    c["brands_used"] = sorted({o["brand"] for o in c["orders"]})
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


@app.delete("/api/customers/{cid}")
async def delete_customer(cid: str, user=Depends(roles("owner"))):
    if await db.orders.count_documents({"customer_id": cid}):
        raise HTTPException(409, "This customer has orders, so they can't be deleted.")
    await db.customers.delete_one({"id": cid})
    return {"ok": True}


# ---------- enquiries ----------
class EnquiryIn(BaseModel):
    name: str
    mobile: str = ""
    brand: str = "delume"
    source: str = ""
    interest: str = ""
    vertical: str = ""
    event_date: str = ""
    budget: float = 0
    status: str = "new"
    follow_up_date: str = ""
    notes: str = ""
    lost_reason: str = ""
    referred_by_brand: str = ""


@app.get("/api/enquiries")
async def list_enquiries(status: str = "", brand: str = "", user=Depends(roles(*STAFF_MONEY))):
    q: dict = {"brand": {"$in": brand_scope(user, brand)}}
    if status:
        q["status"] = status
    return await find_all("enquiries", q, sort=("created_at", -1), limit=500)


@app.post("/api/enquiries")
async def create_enquiry(body: EnquiryIn, user=Depends(roles(*STAFF_MONEY))):
    await get_brand(body.brand)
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
    return {"customer_id": cust["id"], "brand": e.get("brand", "delume"), "enquiry": await get_or_404("enquiries", eid)}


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
    brand: str = "delume"
    vertical: str = ""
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


async def validate_order(body: OrderIn, user, items, subtotal):
    b = await get_brand(body.brand)
    check_brand_access(user, body.brand)
    ids = [i["item_id"] for i in items if i.get("item_id")]
    if ids:
        async for it in db.catalog.find({"id": {"$in": ids}}):
            if it.get("brand") != body.brand:
                raise HTTPException(400, f"\"{it['name']}\" belongs to the other outlet and can't be "
                                         f"sold on a {b['name']} order.")
    limit = float(b.get("discount_limit_pct") or 0)
    if user["role"] != "owner" and subtotal > 0 and float(body.discount or 0) > subtotal * limit / 100 + 0.01:
        raise HTTPException(403, f"Discounts above {limit:g}% at {b['name']} need owner approval")
    vertical = body.vertical if body.vertical in b.get("verticals", []) else (b.get("verticals") or [b["name"]])[0]
    return b, vertical


@app.get("/api/orders")
async def list_orders(stage: str = "", customer_id: str = "", q: str = "", brand: str = "",
                      user=Depends(roles(*OPS))):
    query: dict = {"brand": {"$in": brand_scope(user, brand)}}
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
async def get_order(oid: str, user=Depends(roles(*OPS))):
    o = await get_or_404("orders", oid)
    check_brand_access(user, o.get("brand", "delume"))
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
    b, vertical = await validate_order(body, user, items, subtotal)
    if body.counter and total > 0:
        await ensure_day_open(b["id"], today())
    stage = "delivered" if body.counter else (body.stage if body.stage in STAGES else "quoted")
    doc = {
        "id": new_id(), "order_no": await next_order_no(b["id"]), "brand": b["id"], "customer_id": cust["id"],
        "customer_name": cust["name"], "customer_mobile": cust.get("mobile", ""),
        "vertical": vertical, "items": items, "discount": body.discount, "subtotal": subtotal,
        "total": total, "paid": 0.0, "balance": total, "stage": stage, "counter": body.counter,
        "stage_history": [{"stage": stage, "at": now(), "by": user["name"]}],
        "event_date": body.event_date, "due_date": body.due_date, "notes": body.notes, "links": body.links,
        "created_by": user["id"], "created_at": now(), "order_date": today(), "share_token": share_token(),
    }
    await db.orders.insert_one(doc)
    if body.counter and total > 0:
        await add_payment_internal(doc["id"], total, body.payment_mode, "full", "Counter sale", user)
    return await get_order(doc["id"], user)


@app.put("/api/orders/{oid}")
async def update_order(oid: str, body: OrderIn, user=Depends(roles(*STAFF_MONEY))):
    o = await get_or_404("orders", oid)
    body.brand = o.get("brand", "delume")  # an order never changes outlet
    items = [i.model_dump() for i in body.items]
    subtotal, total = totals(items, body.discount)
    _, vertical = await validate_order(body, user, items, subtotal)
    await db.orders.update_one({"id": oid}, {"$set": {
        "vertical": vertical, "items": items, "discount": body.discount, "subtotal": subtotal,
        "total": total, "balance": round(total - o["paid"], 2), "event_date": body.event_date,
        "due_date": body.due_date, "notes": body.notes, "links": body.links}})
    return await get_order(oid, user)


class StageIn(BaseModel):
    stage: str
    override: bool = False
    reason: str = ""


@app.post("/api/orders/{oid}/stage")
async def move_stage(oid: str, body: StageIn, user=Depends(roles(*OPS))):
    if body.stage not in STAGES:
        raise HTTPException(400, "Unknown stage")
    o = await get_or_404("orders", oid)
    check_brand_access(user, o.get("brand", "delume"))
    s = await settings()
    is_owner = user["role"] == "owner"
    if body.stage == "cancelled" and user["role"] not in STAFF_MONEY:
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
                                          "override": body.override, "reason": body.reason}]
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


async def ensure_day_open(brand, day):
    if await db.closings.find_one({"brand": brand, "date": day}):
        b = await get_brand(brand)
        raise HTTPException(400, f"{b['name']} counter for {day} is already closed. Ask the owner to reopen it, "
                                 "or record this on today's date.")


async def add_payment_internal(order_id, amount, mode, ptype, note, user, pdate=""):
    o = await get_or_404("orders", order_id)
    brand = o.get("brand", "delume")
    await ensure_day_open(brand, pdate or today())
    count = await db.payments.count_documents({"brand": brand})
    b = await get_brand(brand)
    doc = {"id": new_id(), "receipt_no": f"{b['prefix']}-RC-{count + 1:05d}", "order_id": order_id,
           "brand": brand, "order_no": o["order_no"], "customer_id": o["customer_id"],
           "customer_name": o["customer_name"], "amount": round(amount, 2), "mode": mode, "type": ptype,
           "note": note, "date": pdate or today(), "by": user["name"], "created_at": now()}
    await db.payments.insert_one(doc)
    paid = round(o["paid"] + amount, 2)
    await db.orders.update_one({"id": order_id}, {"$set": {"paid": paid, "balance": round(o["total"] - paid, 2)}})
    return clean(doc)


@app.post("/api/payments")
async def add_payment(body: PaymentIn, user=Depends(roles(*STAFF_MONEY))):
    if body.amount <= 0:
        raise HTTPException(400, "Amount must be more than zero")
    o = await get_or_404("orders", body.order_id)
    check_brand_access(user, o.get("brand", "delume"))
    return await add_payment_internal(body.order_id, body.amount, body.mode, body.type, body.note, user, body.date)


@app.get("/api/payments")
async def list_payments(start: str = "", end: str = "", brand: str = "", user=Depends(roles(*STAFF_MONEY))):
    q: dict = {"brand": {"$in": brand_scope(user, brand)}}
    if start or end:
        q["date"] = date_range(start, end)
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
    brand: str = "delume"
    title: str = ""
    date: str
    start: str = "10:00"
    end: str = "12:00"
    location: str = "Studio"
    crew: List[str] = []
    notes: str = ""


async def check_clash(body, exclude=None):
    """Crew are shared across outlets, so a clash is checked across both brands."""
    if not body.crew:
        return
    async for b in db.bookings.find({"date": body.date, "crew": {"$in": body.crew}}):
        if exclude and b["id"] == exclude:
            continue
        if body.start < b["end"] and b["start"] < body.end:
            raise HTTPException(400, f"Crew clash: already booked {b['start']}–{b['end']} for "
                                     f"{b.get('title') or 'another shoot'}")


@app.get("/api/bookings")
async def list_bookings(start: str = "", end: str = "", brand: str = "", user=Depends(roles(*OPS))):
    q: dict = {"brand": {"$in": brand_scope(user, brand)}}
    if start or end:
        q["date"] = date_range(start, end)
    if user["role"] in ("photographer", "editor"):
        q["crew"] = user["id"]
    return await find_all("bookings", q, sort=("date", 1), limit=1000)


@app.post("/api/bookings")
async def create_booking(body: BookingIn, user=Depends(roles(*STAFF_MONEY))):
    title = body.title
    if body.order_id:
        o = await get_or_404("orders", body.order_id)
        body.brand = o.get("brand", "delume")
        title = title or f"{o['order_no']} · {o['customer_name']}"
    check_brand_access(user, body.brand)
    await check_clash(body)
    doc = {"id": new_id(), **body.model_dump(), "title": title, "created_at": now()}
    await db.bookings.insert_one(doc)
    return clean(doc)


@app.put("/api/bookings/{bid}")
async def update_booking(bid: str, body: BookingIn, user=Depends(roles(*STAFF_MONEY))):
    old = await get_or_404("bookings", bid)
    body.brand = old.get("brand", body.brand)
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
    brand: str = ""  # delume | photoplus — each outlet keeps its own expenses
    vertical: str = ""
    note: str = ""


@app.get("/api/expense-categories")
async def expense_categories(user=Depends(roles(*STAFF_MONEY, "purchase"))):
    return await find_all("expense_categories", sort=("group", 1))


@app.get("/api/expenses")
async def list_expenses(start: str = "", end: str = "", brand: str = "", user=Depends(roles(*STAFF_MONEY))):
    q: dict = {"brand": {"$in": brand_scope(user, brand)}}
    if start or end:
        q["date"] = date_range(start, end)
    return await find_all("expenses", q, sort=("date", -1), limit=1000)


@app.post("/api/expenses")
async def create_expense(body: ExpenseIn, user=Depends(roles(*STAFF_MONEY))):
    brand = body.brand
    if body.order_id:
        o = await get_or_404("orders", body.order_id)
        brand = o.get("brand", "delume")
    if brand not in BRAND_IDS:
        raise HTTPException(400, "Choose which outlet this expense belongs to")
    check_brand_access(user, brand)
    if body.mode == "cash":
        await ensure_day_open(brand, body.date or today())
    cat = await db.expense_categories.find_one({"name": body.category})
    doc = {"id": new_id(), **body.model_dump(), "brand": brand, "date": body.date or today(),
           "group": (cat or {}).get("group", "operating"), "by": user["name"], "created_at": now()}
    await db.expenses.insert_one(doc)
    return clean(doc)


@app.delete("/api/expenses/{xid}")
async def delete_expense(xid: str, user=Depends(roles("owner"))):
    e = await get_or_404("expenses", xid)
    if e.get("source") in ("bill", "stock_issue"):
        raise HTTPException(409, "This cost comes from a purchase bill or stock issue — change it in Purchases.")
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
async def dashboard(month: str = "", brand: str = "", user=Depends(roles(*STAFF_MONEY))):
    scope = brand_scope(user, brand)
    bq = {"brand": {"$in": scope}}
    start, end = month_range(month)
    t = today()
    sold = await find_all("orders", {**bq, "order_date": {"$gte": start, "$lte": end},
                                     "stage": {"$nin": ["quoted", "cancelled"]}})
    payments = await find_all("payments", {**bq, "date": {"$gte": start, "$lte": end}})
    active = await find_all("orders", {**bq, "stage": {"$nin": ["quoted", "cancelled"]}, "balance": {"$gt": 0}})
    open_orders = await find_all("orders", {**bq, "stage": {"$nin": ["quoted", "cancelled", "delivered", "closed"]}})
    overdue = [o for o in open_orders if o.get("due_date") and o["due_date"] < t]
    todays = await find_all("bookings", {**bq, "date": t}, sort=("start", 1))
    enq_open = await db.enquiries.count_documents({**bq, "status": {"$in": ["new", "follow_up"]}})
    follow_ups = await find_all("enquiries", {**bq, "status": {"$in": ["new", "follow_up"]},
                                              "follow_up_date": {"$lte": t, "$ne": ""}})
    quotes_open = await db.orders.count_documents({**bq, "stage": "quoted"})
    stage_counts: dict = {}
    for o in open_orders:
        stage_counts[o["stage"]] = stage_counts.get(o["stage"], 0) + 1
    by_brand: dict = {}
    for o in sold:
        by_brand[o["brand"]] = by_brand.get(o["brand"], 0) + o["total"]
    data = {
        "month": start[:7], "sales": round(sum(o["total"] for o in sold), 2), "orders_count": len(sold),
        "collected": round(sum(p["amount"] for p in payments), 2),
        "pending_dues": round(sum(o["balance"] for o in active), 2), "dues_count": len(active),
        "overdue": overdue[:20], "today_bookings": todays, "open_enquiries": enq_open,
        "follow_ups_due": follow_ups[:20], "open_quotes": quotes_open, "stage_counts": stage_counts,
        "sales_by_brand": {k: round(v, 2) for k, v in by_brand.items()},
    }
    if user["role"] == "owner":
        data["pnl"] = await pnl_data(start, end, scope)
    return data


async def pnl_data(start, end, scope):
    s = await settings()
    sold = await find_all("orders", {"brand": {"$in": scope}, "order_date": {"$gte": start, "$lte": end},
                                     "stage": {"$nin": ["quoted", "cancelled"]}})
    expenses = await find_all("expenses", {"brand": {"$in": scope},
                                           "date": {"$gte": start, "$lte": end}})
    gross_sales = sum(o["total"] for o in sold)
    gst_factor = (1 + float(s["gst_rate"]) / 100) if s.get("gst_registered") else 1
    revenue = gross_sales / gst_factor
    by_type: dict = {}
    by_vertical: dict = {}
    by_category: dict = {}
    by_brand: dict = {}
    for o in sold:
        ratio = (o["total"] / o["subtotal"]) if o.get("subtotal") else 1
        for i in o["items"]:
            amt = i.get("amount", 0) * ratio / gst_factor
            by_type[i.get("line_type", "product")] = by_type.get(i.get("line_type", "product"), 0) + amt
            by_category[i.get("category") or "Other"] = by_category.get(i.get("category") or "Other", 0) + amt
        v = o.get("vertical") or "Other"
        by_vertical[v] = by_vertical.get(v, 0) + o["total"] / gst_factor
        by_brand[o["brand"]] = by_brand.get(o["brand"], 0) + o["total"] / gst_factor
    direct_total = op_total = 0.0
    by_exp: dict = {}
    for e in expenses:
        amt = e["amount"]
        if e.get("group") == "direct":
            direct_total += amt
        else:
            op_total += amt
        by_exp[e["category"]] = by_exp.get(e["category"], 0) + amt
    gross = revenue - direct_total
    net = gross - op_total
    r = lambda x: round(x, 2)
    return {
        "start": start, "end": end, "brands": scope, "gross_sales": r(gross_sales),
        "gst": r(gross_sales - revenue), "revenue": r(revenue), "direct_costs": r(direct_total),
        "gross_profit": r(gross), "gross_margin": r(gross / revenue * 100) if revenue else 0,
        "operating_expenses": r(op_total), "net_profit": r(net),
        "net_margin": r(net / revenue * 100) if revenue else 0,
        "revenue_by_type": {k: r(v) for k, v in by_type.items()},
        "revenue_by_vertical": {k: r(v) for k, v in by_vertical.items()},
        "revenue_by_brand": {k: r(v) for k, v in by_brand.items()},
        "revenue_by_category": {k: r(v) for k, v in sorted(by_category.items(), key=lambda x: -x[1])},
        "expenses_by_category": {k: r(v) for k, v in sorted(by_exp.items(), key=lambda x: -x[1])},
    }


@app.get("/api/pnl")
async def pnl(month: str = "", brand: str = "", user=Depends(roles("owner"))):
    start, end = month_range(month)
    return await pnl_data(start, end, brand_scope(user, brand))


@app.get("/api/reports/order-profit")
async def order_profit(month: str = "", brand: str = "", user=Depends(roles("owner"))):
    start, end = month_range(month)
    orders = await find_all("orders", {"brand": {"$in": brand_scope(user, brand)},
                                       "order_date": {"$gte": start, "$lte": end},
                                       "stage": {"$nin": ["quoted", "cancelled"]}})
    out = []
    for o in orders:
        costs = sum([e["amount"] async for e in db.expenses.find({"order_id": o["id"]})])
        out.append({"id": o["id"], "order_no": o["order_no"], "brand": o["brand"],
                    "customer_name": o["customer_name"], "vertical": o.get("vertical"), "total": o["total"],
                    "costs": round(costs, 2), "profit": round(o["total"] - costs, 2)})
    return sorted(out, key=lambda x: -x["profit"])


# =====================================================================
# Central purchasing: vendors, stock, purchase orders, bills, payments
# ---------------------------------------------------------------------
# Buying is central (one place for both outlets). Costs reach an outlet's
# books in exactly one of two ways, so nothing is counted twice:
#   * expense lines on a bill (lab charges, freelancers, rent…) are charged
#     to the outlet chosen on the line when the bill is saved;
#   * stock lines (frames, paper, album covers…) go into central stock at
#     cost, and become an outlet expense only when issued to that outlet.
# =====================================================================
PURCHASERS = ["owner", "purchase"]


async def next_no(counter, prefix):
    c = await db.counters.find_one_and_update({"id": counter}, {"$inc": {"seq": 1}}, upsert=True,
                                              return_document=True)
    return f"{prefix}-{c['seq']:04d}"


async def cost_basis(line_total, taxable):
    """Cost booked to stock/expenses: excl. GST when GST credit can be claimed."""
    s = await settings()
    return taxable if s.get("gst_registered") else line_total


# ---------- vendors ----------
class VendorIn(BaseModel):
    name: str
    category: str = ""
    phone: str = ""
    gstin: str = ""
    address: str = ""
    payment_terms_days: int = 0
    notes: str = ""
    active: bool = True


@app.get("/api/vendors")
async def list_vendors(user=Depends(roles(*PURCHASERS))):
    vendors = await find_all("vendors", sort=("name", 1))
    for v in vendors:
        bills = await find_all("purchase_bills", {"vendor_id": v["id"], "status": {"$ne": "cancelled"}})
        v["outstanding"] = round(sum(b["balance"] for b in bills), 2)
        v["purchases"] = round(sum(b["total"] for b in bills), 2)
    return vendors


@app.post("/api/vendors")
async def create_vendor(body: VendorIn, user=Depends(roles(*PURCHASERS))):
    if await db.vendors.find_one({"name": body.name}):
        raise HTTPException(400, "A vendor with this name already exists")
    doc = {"id": new_id(), **body.model_dump(), "created_at": now()}
    await db.vendors.insert_one(doc)
    return clean(doc)


@app.put("/api/vendors/{vid}")
async def update_vendor(vid: str, body: VendorIn, user=Depends(roles(*PURCHASERS))):
    await get_or_404("vendors", vid)
    await db.vendors.update_one({"id": vid}, {"$set": body.model_dump()})
    return await get_or_404("vendors", vid)


@app.delete("/api/vendors/{vid}")
async def delete_vendor(vid: str, user=Depends(roles("owner"))):
    if await db.purchase_bills.count_documents({"vendor_id": vid}) or \
            await db.purchase_orders.count_documents({"vendor_id": vid}):
        raise HTTPException(409, "This vendor has bills or orders — mark them inactive instead.")
    await db.vendors.delete_one({"id": vid})
    return {"ok": True}


# ---------- stock ----------
class StockItemIn(BaseModel):
    name: str
    unit: str = "piece"
    category: str = ""
    reorder_level: float = 0
    active: bool = True


@app.get("/api/stock")
async def list_stock(user=Depends(roles(*PURCHASERS))):
    items = await find_all("stock_items", sort=("name", 1), limit=2000)
    for i in items:
        i["value"] = round(i.get("qty", 0) * i.get("avg_cost", 0), 2)
        i["low"] = i.get("reorder_level", 0) > 0 and i.get("qty", 0) <= i["reorder_level"]
    return items


@app.post("/api/stock")
async def create_stock_item(body: StockItemIn, user=Depends(roles(*PURCHASERS))):
    if await db.stock_items.find_one({"name": body.name}):
        raise HTTPException(400, "A stock item with this name already exists")
    doc = {"id": new_id(), **body.model_dump(), "qty": 0.0, "avg_cost": 0.0, "created_at": now()}
    await db.stock_items.insert_one(doc)
    return clean(doc)


@app.put("/api/stock/{sid}")
async def update_stock_item(sid: str, body: StockItemIn, user=Depends(roles(*PURCHASERS))):
    await get_or_404("stock_items", sid)
    await db.stock_items.update_one({"id": sid}, {"$set": body.model_dump()})
    return await get_or_404("stock_items", sid)


@app.get("/api/stock/{sid}/moves")
async def stock_moves(sid: str, user=Depends(roles(*PURCHASERS))):
    return await find_all("stock_moves", {"item_id": sid}, sort=("created_at", -1), limit=300)


async def stock_in(item_id, qty, unit_cost, ref_type, ref_id, note, user):
    it = await get_or_404("stock_items", item_id)
    old_q, old_c = float(it.get("qty", 0)), float(it.get("avg_cost", 0))
    new_q = old_q + qty
    avg = ((max(old_q, 0) * old_c) + qty * unit_cost) / new_q if new_q > 0 else unit_cost
    await db.stock_items.update_one({"id": item_id}, {"$set": {"qty": round(new_q, 3), "avg_cost": round(avg, 4)}})
    await db.stock_moves.insert_one({"id": new_id(), "item_id": item_id, "item_name": it["name"], "type": "in",
                                     "qty": qty, "rate": round(unit_cost, 4), "value": round(qty * unit_cost, 2),
                                     "ref_type": ref_type, "ref_id": ref_id, "note": note, "date": today(),
                                     "by": user["name"], "created_at": now()})


async def stock_out(item_id, qty, ref_type, ref_id, note, user, brand="", mtype="issue"):
    it = await get_or_404("stock_items", item_id)
    if qty > float(it.get("qty", 0)) + 1e-9:
        raise HTTPException(400, f"Only {it.get('qty', 0):g} {it.get('unit', '')} of {it['name']} in stock")
    rate = float(it.get("avg_cost", 0))
    await db.stock_items.update_one({"id": item_id}, {"$set": {"qty": round(float(it["qty"]) - qty, 3)}})
    await db.stock_moves.insert_one({"id": new_id(), "item_id": item_id, "item_name": it["name"], "type": mtype,
                                     "qty": -qty, "rate": round(rate, 4), "value": round(-qty * rate, 2),
                                     "brand": brand, "ref_type": ref_type, "ref_id": ref_id, "note": note,
                                     "date": today(), "by": user["name"], "created_at": now()})
    return it, rate


class IssueIn(BaseModel):
    item_id: str
    qty: float
    brand: str
    order_id: str = ""
    note: str = ""
    date: str = ""


@app.post("/api/stock/issue")
async def issue_stock(body: IssueIn, user=Depends(roles(*PURCHASERS))):
    """Send stock from the central store to an outlet: its cost becomes that outlet's expense."""
    if body.qty <= 0:
        raise HTTPException(400, "Quantity must be more than zero")
    await get_brand(body.brand)
    if body.order_id:
        o = await get_or_404("orders", body.order_id)
        if o.get("brand") != body.brand:
            raise HTTPException(400, "That order belongs to the other outlet")
    issue_id = new_id()
    it, rate = await stock_out(body.item_id, body.qty, "issue", issue_id, body.note, user, body.brand)
    amount = round(body.qty * rate, 2)
    await db.expenses.insert_one({
        "id": new_id(), "date": body.date or today(), "category": "Material consumed", "group": "direct",
        "amount": amount, "mode": "stock", "vendor": "Central store", "order_id": body.order_id,
        "brand": body.brand, "vertical": "", "note": f"{body.qty:g} {it.get('unit', '')} {it['name']}"
        + (f" · {body.note}" if body.note else ""), "source": "stock_issue", "source_id": issue_id,
        "by": user["name"], "created_at": now()})
    return {"ok": True, "amount": amount}


class AdjustIn(BaseModel):
    item_id: str
    qty: float  # + found / - damaged or lost
    reason: str


@app.post("/api/stock/adjust")
async def adjust_stock(body: AdjustIn, user=Depends(roles("owner"))):
    if not body.reason:
        raise HTTPException(400, "Give a reason for the adjustment")
    if body.qty > 0:
        it = await get_or_404("stock_items", body.item_id)
        await stock_in(body.item_id, body.qty, float(it.get("avg_cost", 0)), "adjust", "", body.reason, user)
    elif body.qty < 0:
        await stock_out(body.item_id, -body.qty, "adjust", "", body.reason, user, mtype="adjust")
    return {"ok": True}


# ---------- purchase lines (shared by orders and bills) ----------
class PurchaseLine(BaseModel):
    kind: str = "stock"  # stock | expense
    item_id: str = ""
    description: str = ""
    qty: float = 1
    rate: float = 0
    gst_pct: float = 0
    brand: str = ""  # outlet, for expense lines
    expense_category: str = ""
    order_id: str = ""


async def price_lines(lines: List[PurchaseLine], for_bill=False):
    out, taxable_t, gst_t = [], 0.0, 0.0
    if not lines:
        raise HTTPException(400, "Add at least one line")
    for ln in lines:
        d = ln.model_dump()
        if d["kind"] not in ("stock", "expense"):
            raise HTTPException(400, "Line type must be stock or expense")
        if d["qty"] <= 0:
            raise HTTPException(400, "Quantity must be more than zero")
        if d["kind"] == "stock":
            it = await get_or_404("stock_items", d["item_id"]) if d["item_id"] else None
            if not it:
                raise HTTPException(400, "Choose a stock item for every stock line")
            d["description"] = d["description"] or it["name"]
            d["unit"] = it.get("unit", "")
            d["brand"] = ""
        else:
            if not d["description"]:
                raise HTTPException(400, "Describe every expense line")
            if for_bill and d["brand"] not in BRAND_IDS:
                raise HTTPException(400, f"Choose the outlet for \"{d['description']}\"")
            if for_bill and not d["expense_category"]:
                raise HTTPException(400, f"Choose the expense category for \"{d['description']}\"")
        d["taxable"] = round(d["qty"] * d["rate"], 2)
        d["gst"] = round(d["taxable"] * d["gst_pct"] / 100, 2)
        d["total"] = round(d["taxable"] + d["gst"], 2)
        taxable_t += d["taxable"]
        gst_t += d["gst"]
        out.append(d)
    return out, round(taxable_t, 2), round(gst_t, 2), round(taxable_t + gst_t, 2)


# ---------- purchase orders ----------
class POIn(BaseModel):
    vendor_id: str
    date: str = ""
    expected_date: str = ""
    lines: List[PurchaseLine]
    notes: str = ""


@app.get("/api/purchase-orders")
async def list_pos(status: str = "", user=Depends(roles(*PURCHASERS))):
    q = {"status": status} if status else {}
    return await find_all("purchase_orders", q, sort=("created_at", -1), limit=500)


@app.get("/api/purchase-orders/{pid}")
async def get_po(pid: str, user=Depends(roles(*PURCHASERS))):
    return await get_or_404("purchase_orders", pid)


@app.post("/api/purchase-orders")
async def create_po(body: POIn, user=Depends(roles(*PURCHASERS))):
    v = await get_or_404("vendors", body.vendor_id)
    lines, taxable, gst, total = await price_lines(body.lines)
    doc = {"id": new_id(), "po_no": await next_no("po", "PO"), "vendor_id": v["id"], "vendor_name": v["name"],
           "date": body.date or today(), "expected_date": body.expected_date, "lines": lines, "taxable": taxable,
           "gst": gst, "total": total, "status": "draft", "notes": body.notes, "bill_id": "",
           "by": user["name"], "created_at": now()}
    await db.purchase_orders.insert_one(doc)
    return clean(doc)


@app.put("/api/purchase-orders/{pid}")
async def update_po(pid: str, body: POIn, user=Depends(roles(*PURCHASERS))):
    po = await get_or_404("purchase_orders", pid)
    if po["status"] in ("billed", "cancelled"):
        raise HTTPException(400, "This order is already billed or cancelled")
    v = await get_or_404("vendors", body.vendor_id)
    lines, taxable, gst, total = await price_lines(body.lines)
    await db.purchase_orders.update_one({"id": pid}, {"$set": {
        "vendor_id": v["id"], "vendor_name": v["name"], "date": body.date or po["date"],
        "expected_date": body.expected_date, "lines": lines, "taxable": taxable, "gst": gst, "total": total,
        "notes": body.notes}})
    return await get_or_404("purchase_orders", pid)


class POStatusIn(BaseModel):
    status: str


@app.post("/api/purchase-orders/{pid}/status")
async def po_status(pid: str, body: POStatusIn, user=Depends(roles(*PURCHASERS))):
    po = await get_or_404("purchase_orders", pid)
    if body.status not in ("draft", "ordered", "cancelled"):
        raise HTTPException(400, "Status can be draft, ordered or cancelled — convert to a bill to receive it")
    if po["status"] == "billed":
        raise HTTPException(400, "This order is already billed")
    await db.purchase_orders.update_one({"id": pid}, {"$set": {"status": body.status}})
    return await get_or_404("purchase_orders", pid)


# ---------- purchase bills ----------
class BillIn(BaseModel):
    vendor_id: str
    bill_no: str = ""
    date: str = ""
    due_date: str = ""
    po_id: str = ""
    lines: List[PurchaseLine]
    notes: str = ""


@app.get("/api/purchase-bills")
async def list_bills(status: str = "", vendor_id: str = "", start: str = "", end: str = "",
                     user=Depends(roles(*PURCHASERS))):
    q: dict = {}
    if status == "unpaid":
        q["balance"] = {"$gt": 0}
        q["status"] = {"$ne": "cancelled"}
    elif status:
        q["status"] = status
    if vendor_id:
        q["vendor_id"] = vendor_id
    if start or end:
        q["date"] = date_range(start, end)
    return await find_all("purchase_bills", q, sort=("date", -1), limit=1000)


@app.get("/api/purchase-bills/{bid}")
async def get_bill(bid: str, user=Depends(roles(*PURCHASERS))):
    b = await get_or_404("purchase_bills", bid)
    b["payments"] = await find_all("vendor_payments", {"bill_id": bid}, sort=("created_at", 1))
    return b


@app.post("/api/purchase-bills")
async def create_bill(body: BillIn, user=Depends(roles(*PURCHASERS))):
    v = await get_or_404("vendors", body.vendor_id)
    po = await get_or_404("purchase_orders", body.po_id) if body.po_id else None
    if po and po["status"] in ("billed", "cancelled"):
        raise HTTPException(400, "That purchase order is already billed or cancelled")
    lines, taxable, gst, total = await price_lines(body.lines, for_bill=True)
    d = body.date or today()
    due = body.due_date or (date.fromisoformat(d) + timedelta(days=int(v.get("payment_terms_days") or 0))).isoformat()
    bid = new_id()
    doc = {"id": bid, "ref_no": await next_no("bill", "PB"), "bill_no": body.bill_no, "vendor_id": v["id"],
           "vendor_name": v["name"], "date": d, "due_date": due, "po_id": body.po_id, "lines": lines,
           "taxable": taxable, "gst": gst, "total": total, "paid": 0.0, "balance": total, "status": "unpaid",
           "notes": body.notes, "by": user["name"], "created_at": now()}
    # book the effects: stock in, outlet expenses
    for ln in lines:
        cost = await cost_basis(ln["total"], ln["taxable"])
        if ln["kind"] == "stock":
            await stock_in(ln["item_id"], ln["qty"], cost / ln["qty"], "bill", bid, f"{v['name']} {body.bill_no}".strip(), user)
        else:
            cat = await db.expense_categories.find_one({"name": ln["expense_category"]})
            await db.expenses.insert_one({
                "id": new_id(), "date": d, "category": ln["expense_category"],
                "group": (cat or {}).get("group", "operating"), "amount": round(cost, 2), "mode": "credit",
                "vendor": v["name"], "order_id": ln.get("order_id", ""), "brand": ln["brand"], "vertical": "",
                "note": ln["description"] + (f" · bill {body.bill_no}" if body.bill_no else ""),
                "source": "bill", "source_id": bid, "by": user["name"], "created_at": now()})
    await db.purchase_bills.insert_one(doc)
    if po:
        await db.purchase_orders.update_one({"id": po["id"]}, {"$set": {"status": "billed", "bill_id": bid}})
    return await get_bill(bid, user)


@app.delete("/api/purchase-bills/{bid}")
async def delete_bill(bid: str, user=Depends(roles("owner"))):
    """Reverse a bill entered by mistake: removes its stock and outlet expenses."""
    b = await get_or_404("purchase_bills", bid)
    if b["paid"] > 0:
        raise HTTPException(409, "This bill has payments — delete those first")
    for ln in b["lines"]:
        if ln["kind"] == "stock":
            it = await get_or_404("stock_items", ln["item_id"])
            if float(it.get("qty", 0)) + 1e-9 < ln["qty"]:
                raise HTTPException(409, f"{it['name']} from this bill has already been issued — "
                                         "adjust stock instead of deleting the bill")
    for ln in b["lines"]:
        if ln["kind"] == "stock":
            await stock_out(ln["item_id"], ln["qty"], "bill_reversal", bid, "Bill deleted", user, mtype="adjust")
    await db.expenses.delete_many({"source": "bill", "source_id": bid})
    if b.get("po_id"):
        await db.purchase_orders.update_one({"id": b["po_id"]}, {"$set": {"status": "ordered", "bill_id": ""}})
    await db.purchase_bills.delete_one({"id": bid})
    return {"ok": True}


# ---------- vendor payments ----------
class VendorPaymentIn(BaseModel):
    bill_id: str
    amount: float
    mode: str = "bank"
    date: str = ""
    reference: str = ""


@app.post("/api/vendor-payments")
async def pay_vendor(body: VendorPaymentIn, user=Depends(roles(*PURCHASERS))):
    b = await get_or_404("purchase_bills", body.bill_id)
    if body.amount <= 0:
        raise HTTPException(400, "Amount must be more than zero")
    if body.amount > b["balance"] + 0.01:
        raise HTTPException(400, f"Only ₹{b['balance']:,.2f} is due on this bill")
    doc = {"id": new_id(), "bill_id": b["id"], "bill_ref": b["ref_no"], "vendor_id": b["vendor_id"],
           "vendor_name": b["vendor_name"], "amount": round(body.amount, 2), "mode": body.mode,
           "date": body.date or today(), "reference": body.reference, "by": user["name"], "created_at": now()}
    await db.vendor_payments.insert_one(doc)
    paid = round(b["paid"] + body.amount, 2)
    bal = round(b["total"] - paid, 2)
    await db.purchase_bills.update_one({"id": b["id"]}, {"$set": {
        "paid": paid, "balance": bal, "status": "paid" if bal <= 0.01 else "part paid"}})
    return clean(doc)


@app.delete("/api/vendor-payments/{pid}")
async def delete_vendor_payment(pid: str, user=Depends(roles("owner"))):
    p = await get_or_404("vendor_payments", pid)
    b = await get_or_404("purchase_bills", p["bill_id"])
    paid = round(b["paid"] - p["amount"], 2)
    bal = round(b["total"] - paid, 2)
    await db.purchase_bills.update_one({"id": b["id"]}, {"$set": {
        "paid": paid, "balance": bal, "status": "unpaid" if paid <= 0 else "part paid"}})
    await db.vendor_payments.delete_one({"id": pid})
    return {"ok": True}


# ---------- purchase overview ----------
@app.get("/api/purchases/summary")
async def purchases_summary(month: str = "", user=Depends(roles(*PURCHASERS))):
    start, end = month_range(month)
    t = today()
    open_bills = await find_all("purchase_bills", {"balance": {"$gt": 0}, "status": {"$ne": "cancelled"}})
    ageing = {"not_due": 0.0, "0_30": 0.0, "31_60": 0.0, "60_plus": 0.0}
    by_vendor: dict = {}
    for b in open_bills:
        days = (date.fromisoformat(t) - date.fromisoformat(b["due_date"] or b["date"])).days
        k = "not_due" if days <= 0 else "0_30" if days <= 30 else "31_60" if days <= 60 else "60_plus"
        ageing[k] += b["balance"]
        v = by_vendor.setdefault(b["vendor_id"], {"vendor_id": b["vendor_id"], "vendor_name": b["vendor_name"],
                                                  "outstanding": 0.0, "overdue": 0.0, "bills": 0})
        v["outstanding"] += b["balance"]
        v["bills"] += 1
        if days > 0:
            v["overdue"] += b["balance"]
    month_bills = await find_all("purchase_bills", {"date": {"$gte": start, "$lte": end}})
    issues = await find_all("stock_moves", {"type": "issue", "date": {"$gte": start, "$lte": end}})
    issued_by_brand: dict = {}
    for m in issues:
        issued_by_brand[m.get("brand", "")] = issued_by_brand.get(m.get("brand", ""), 0) + -m["value"]
    stock = await list_stock(user)
    r = lambda x: round(x, 2)
    return {
        "month": start[:7], "payables": r(sum(b["balance"] for b in open_bills)),
        "ageing": {k: r(v) for k, v in ageing.items()},
        "by_vendor": sorted([{**v, "outstanding": r(v["outstanding"]), "overdue": r(v["overdue"])}
                             for v in by_vendor.values()], key=lambda x: -x["outstanding"]),
        "purchases_month": r(sum(b["total"] for b in month_bills)),
        "gst_input_month": r(sum(b["gst"] for b in month_bills)),
        "stock_value": r(sum(i["value"] for i in stock)),
        "low_stock": [i for i in stock if i["low"] and i.get("active", True)],
        "issued_by_brand": {k: r(v) for k, v in issued_by_brand.items()},
    }


# =====================================================================
# Public bill link (sent to customers on WhatsApp; no login needed)
# =====================================================================
@app.get("/api/public/bill/{token}")
async def public_bill(token: str):
    if len(token) < 20:
        raise HTTPException(404, "Bill not found")
    o = await db.orders.find_one({"share_token": token})
    if not o:
        raise HTTPException(404, "Bill not found")
    b = await get_brand(o.get("brand", "delume"))
    s = await settings()
    keep = ("order_no", "order_date", "customer_name", "subtotal", "discount", "total", "paid", "balance",
            "event_date", "due_date", "stage", "brand", "counter")
    order = {k: o.get(k) for k in keep}
    order["items"] = [{k: i.get(k) for k in ("name", "variant", "qty", "price", "urgent")} for i in o.get("items", [])]
    brand = {k: b.get(k, "") for k in ("id", "name", "tagline", "descriptor", "address", "phone", "upi_id", "logo")}
    names = [x["name"] for x in await find_all("brands")]
    biz = s.get("business_name", "")
    return {"order": order, "brand": brand,
            "settings": {"business_name": "" if biz in names else biz, "gstin": s.get("gstin", ""),
                         "gst_registered": s.get("gst_registered", False), "gst_rate": s.get("gst_rate", 18),
                         "advance_pct": s.get("advance_pct", 30)}}


@app.get("/api/orders/{oid}/share")
async def order_share(oid: str, user=Depends(roles(*STAFF_MONEY))):
    o = await get_or_404("orders", oid)
    check_brand_access(user, o.get("brand", "delume"))
    tok = o.get("share_token")
    if not tok:
        tok = share_token()
        await db.orders.update_one({"id": oid}, {"$set": {"share_token": tok}})
    return {"token": tok}


# =====================================================================
# Daily cash & counter closing (per outlet)
# =====================================================================
class CashMoveIn(BaseModel):
    brand: str
    type: str  # in | out
    amount: float
    reason: str
    date: str = ""


@app.get("/api/cash-moves")
async def list_cash_moves(brand: str, date: str = "", user=Depends(roles(*STAFF_MONEY))):
    check_brand_access(user, brand)
    return await find_all("cash_moves", {"brand": brand, "date": date or today()}, sort=("created_at", 1))


@app.post("/api/cash-moves")
async def add_cash_move(body: CashMoveIn, user=Depends(roles(*STAFF_MONEY))):
    check_brand_access(user, body.brand)
    if body.type not in ("in", "out") or body.amount <= 0:
        raise HTTPException(400, "Enter a cash in or cash out amount")
    if not body.reason:
        raise HTTPException(400, "Give a reason")
    d = body.date or today()
    await ensure_day_open(body.brand, d)
    doc = {"id": new_id(), "brand": body.brand, "date": d, "type": body.type, "amount": round(body.amount, 2),
           "reason": body.reason, "by": user["name"], "created_at": now()}
    await db.cash_moves.insert_one(doc)
    return clean(doc)


@app.delete("/api/cash-moves/{mid}")
async def delete_cash_move(mid: str, user=Depends(roles("owner"))):
    m = await get_or_404("cash_moves", mid)
    await ensure_day_open(m["brand"], m["date"])
    await db.cash_moves.delete_one({"id": mid})
    return {"ok": True}


async def day_figures(brand, day):
    prev = await db.closings.find({"brand": brand, "date": {"$lt": day}}).sort("date", -1).limit(1).to_list(1)
    opening = float(prev[0]["counted_cash"]) if prev else 0.0
    pays = await find_all("payments", {"brand": brand, "date": day})
    by_mode = {m: 0.0 for m in ("cash", "upi", "card", "bank")}
    for p in pays:
        by_mode[p.get("mode", "cash")] = by_mode.get(p.get("mode", "cash"), 0) + p["amount"]
    exps = await find_all("expenses", {"brand": brand, "date": day, "mode": "cash"})
    cash_exp = sum(e["amount"] for e in exps if not e.get("source"))
    moves = await find_all("cash_moves", {"brand": brand, "date": day}, sort=("created_at", 1))
    cin = sum(m["amount"] for m in moves if m["type"] == "in")
    cout = sum(m["amount"] for m in moves if m["type"] == "out")
    orders = await find_all("orders", {"brand": brand, "order_date": day, "stage": {"$ne": "cancelled"}})
    r = lambda x: round(x, 2)
    return {
        "brand": brand, "date": day, "previous_close_date": prev[0]["date"] if prev else "",
        "opening_cash": r(opening), "cash_sales": r(by_mode["cash"]), "cash_in": r(cin), "cash_out": r(cout),
        "cash_expenses": r(cash_exp),
        "expected_cash": r(opening + by_mode["cash"] + cin - cout - cash_exp),
        "upi": r(by_mode["upi"]), "card": r(by_mode["card"]), "bank": r(by_mode["bank"]),
        "total_collected": r(sum(by_mode.values())), "payments_count": len(pays),
        "bills_count": len([o for o in orders if o.get("counter")]), "new_orders_count": len(orders),
        "sales_value": r(sum(o["total"] for o in orders if o["stage"] != "quoted")),
        "moves": moves, "cash_expense_list": [e for e in exps if not e.get("source")],
    }


@app.get("/api/closing")
async def closing_preview(brand: str, date: str = "", user=Depends(roles(*STAFF_MONEY))):
    check_brand_access(user, brand)
    d = date or today()
    closed = await db.closings.find_one({"brand": brand, "date": d})
    return {"figures": await day_figures(brand, d), "closing": clean(closed)}


class ClosingIn(BaseModel):
    brand: str
    date: str = ""
    counted_cash: float
    denominations: dict = {}
    upi_checked: bool = False
    note: str = ""


@app.post("/api/closing")
async def close_day(body: ClosingIn, user=Depends(roles(*STAFF_MONEY))):
    check_brand_access(user, body.brand)
    d = body.date or today()
    if d > today():
        raise HTTPException(400, "You can't close a future day")
    if await db.closings.find_one({"brand": body.brand, "date": d}):
        raise HTTPException(400, "This day is already closed")
    f = await day_figures(body.brand, d)
    diff = round(body.counted_cash - f["expected_cash"], 2)
    if abs(diff) >= 1 and not body.note:
        raise HTTPException(400, f"Cash is {'short' if diff < 0 else 'over'} by ₹{abs(diff):,.0f} — add a note explaining it")
    doc = {"id": new_id(), "brand": body.brand, "date": d, **{k: v for k, v in f.items() if k not in ("moves", "cash_expense_list")},
           "counted_cash": round(body.counted_cash, 2), "difference": diff, "denominations": body.denominations,
           "upi_checked": body.upi_checked, "note": body.note, "closed_by": user["name"], "closed_at": now()}
    await db.closings.insert_one(doc)
    return clean(doc)


@app.delete("/api/closing/{cid}")
async def reopen_day(cid: str, user=Depends(roles("owner"))):
    c = await get_or_404("closings", cid)
    later = await db.closings.find_one({"brand": c["brand"], "date": {"$gt": c["date"]}})
    if later:
        raise HTTPException(400, f"Reopen {later['date']} first — later days carry this day's cash forward")
    await db.closings.delete_one({"id": cid})
    return {"ok": True}


@app.get("/api/closings")
async def list_closings(brand: str = "", start: str = "", end: str = "", user=Depends(roles(*STAFF_MONEY))):
    q: dict = {"brand": {"$in": brand_scope(user, brand)}}
    if start or end:
        q["date"] = date_range(start, end)
    return await find_all("closings", q, sort=("date", -1), limit=120)
