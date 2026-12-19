"""Initial catalog for delumé, built from the rate card and product list.

Price 0 means "price not set yet": staff can still type a price on the order line.
"""

STUDIOS, WEDDINGS, FILMS, COMMERCIAL, CREATIVE = (
    "delumé Studios", "delumé Weddings", "delumé Films", "delumé Commercial", "delumé Creative",
)

PHOTOPLUS = "Photoplus"
PHOTOPLUS_CATEGORIES = {"Albums and photobooks", "Editing and designing", "Frames and products", "Photo printing"}

ID_SETS = [{"name": "8 photos", "price": 100}, {"name": "16 photos", "price": 150}, {"name": "24 photos", "price": 200}]


def v(name, price=0, **extra):
    return {"name": name, "price": price, **extra}


def brand_for(category):
    return "photoplus" if category in PHOTOPLUS_CATEGORIES else "delume"


def item(name, category, line_type, variants, vertical=STUDIOS, unit="piece", price_type="fixed"):
    brand = brand_for(category)
    if brand == "photoplus":
        vertical = PHOTOPLUS
    return {
        "name": name, "category": category, "line_type": line_type, "vertical": vertical, "brand": brand,
        "unit": unit, "price_type": price_type, "variants": variants, "active": True,
    }


def catalog():
    items = []
    P = "Photo printing"
    for n in ["Passport size photos", "Stamp size photos", "Visa photos", "ID card photos"]:
        items.append(item(n, P, "product", [dict(x) for x in ID_SETS], unit="set", price_type="set"))
    items.append(item("Mobile prints 4x6", P, "product",
                      [v("4x6", 30, urgent_price=60, slabs=[{"min_qty": 51, "price": 25}])],
                      unit="photo", price_type="slab"))
    items.append(item("Mobile prints 6x8", P, "product", [v("6x8", 0, urgent_price=100)], unit="photo"))
    items.append(item("Mobile prints 8x12", P, "product", [v("8x12", 0, urgent_price=150)], unit="photo"))
    for size in ["5x7", "10x12", "12x18", "12x36 panoramic", "A4"]:
        items.append(item(f"{size} photo print", P, "product", [v(size)], unit="photo"))
    items.append(item("Old photo reprint", P, "product", [v("Standard")]))

    F = "Frames and products"
    items.append(item("Photo frame", F, "product",
                      [v(s) for s in ["4x6", "5x7", "6x8", "8x12", "10x12", "12x18"]]))
    for n in ["Collage frame", "LED photo frame", "Tabletop photo frame", "Acrylic photo frame",
              "Customized photo frame", "Photo standy"]:
        items.append(item(n, F, "product", [v("Standard")]))

    S = "Professional photography"
    items.append(item("Portrait photography", S, "service",
                      [v("HD soft copy - single", 200), v("HD soft copy - family / joint", 250)], unit="session"))
    items.append(item("Extra print with portrait", S, "product",
                      [v("4x6", 50), v("6x8", 100), v("8x12", 150), v("12x18", 200)], unit="photo"))
    for n in ["Individual photoshoot", "Couple photoshoot", "Family photoshoot", "Kids photography",
              "Newborn photography", "Maternity photography", "Birthday photography", "Cake smash photography",
              "Model portfolio photography", "Personal portfolio photography"]:
        items.append(item(n, S, "service", [v("Standard")], unit="session"))

    T = "Special photography"
    for n in ["Baby photoshoot", "Newborn theme photoshoot", "Kids theme photoshoot", "Maternity theme photoshoot",
              "Milk bath photoshoot", "Outdoor photoshoot", "Festival photoshoot", "Mini session photoshoot"]:
        items.append(item(n, T, "service", [v("Standard")], unit="session"))

    A = "Albums and photobooks"
    items.append(item("Photo album", A, "product", [v("6x8"), v("8x12"), v("12x18")], unit="album"))
    items.append(item("Premium wedding album", A, "product", [v("Standard")], vertical=WEDDINGS, unit="album"))
    for n in ["Baby album", "Maternity album", "Customized photobook", "Coffee table album"]:
        items.append(item(n, A, "product", [v("Standard")], unit="album"))

    V = "Video and cinematography"
    for n in ["Birthday videography", "Baby announcement video", "Maternity video", "Cinematic reel"]:
        items.append(item(n, V, "service", [v("Standard")], vertical=FILMS, unit="video"))

    E = "Editing and designing"
    for n in ["Photo retouching", "Background removal", "Background change", "Photo restoration"]:
        items.append(item(n, E, "addon", [v("Basic"), v("Advanced")], unit="photo"))
    for n in ["Album designing", "Photo collage designing", "Invitation card designing",
              "Birthday poster designing", "Customized photo designing"]:
        items.append(item(n, E, "addon", [v("Standard")], vertical=CREATIVE, unit="design"))

    K = "Packages"
    tiers = {"Maternity": (2999, 4999, 8999), "Kids": (2999, 4999, 8999), "Newborn": (4999, 6999, 9999)}
    for name, (s, g, d) in tiers.items():
        items.append(item(f"{name} shoot package", K, "package",
                          [v("Silver", s, entitlements=[]), v("Gold", g, entitlements=[]),
                           v("Diamond", d, entitlements=[])], unit="package"))
    return items


EXPENSE_CATEGORIES = [
    {"name": "Lab / print charges", "group": "direct"},
    {"name": "Frame and album material", "group": "direct"},
    {"name": "Freelancer crew", "group": "direct"},
    {"name": "Outsourced editing", "group": "direct"},
    {"name": "Shoot travel", "group": "direct"},
    {"name": "Props and costumes", "group": "direct"},
    {"name": "Location fees", "group": "direct"},
    {"name": "Material consumed", "group": "direct"},
    {"name": "Rent", "group": "operating"},
    {"name": "Salaries", "group": "operating"},
    {"name": "Electricity", "group": "operating"},
    {"name": "Internet and phone", "group": "operating"},
    {"name": "Marketing and ads", "group": "operating"},
    {"name": "Software and subscriptions", "group": "operating"},
    {"name": "Equipment repair", "group": "operating"},
    {"name": "Insurance", "group": "operating"},
    {"name": "Bank charges", "group": "operating"},
    {"name": "Loan interest", "group": "operating"},
    {"name": "Other", "group": "operating"},
]

DEFAULT_SETTINGS = {
    "business_name": "",
    "tagline": "Life, painted in light.",
    "address": "Karad, Maharashtra",
    "phone": "",
    "gstin": "",
    "gst_registered": False,
    "gst_rate": 18,
    "advance_pct": 30,
    "free_revisions": 2,
    "upi_id": "",
    "shared_split_delume_pct": 50,  # only used once, to split old shared expenses
}

DEFAULT_BRANDS = [
    {"id": "delume", "name": "delumé", "prefix": "DL", "tagline": "Life, painted in light.",
     "descriptor": "Photography · Newborn · Kids · Maternity", "address": "Karad, Maharashtra", "phone": "",
     "upi_id": "", "discount_limit_pct": 5, "logo": "", "order": 1,
     "verticals": ["delumé Studios", "delumé Weddings", "delumé Films", "delumé Commercial", "delumé Creative"]},
    {"id": "photoplus", "name": "Photoplus", "prefix": "PP", "tagline": "Prints, frames and photos, every day.",
     "descriptor": "Photo printing · Frames · Albums · Editing", "address": "Karad, Maharashtra", "phone": "",
     "upi_id": "", "discount_limit_pct": 15, "logo": "", "order": 2, "verticals": ["Photoplus"]},
]
