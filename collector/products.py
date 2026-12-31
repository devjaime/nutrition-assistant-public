"""Usage: python3 -m collector.products {jumbo|santaisabel} [fill]

With "fill" it only searches for the foods that have no products yet.

Jumbo is read through its published API (openapi.json). Santa Isabel, through its
search pages, because its robots.txt excludes /api/.
"""
import datetime, json, pathlib, sys, unicodedata, urllib.parse
from .staples import CATEGORIES, GROUPS
from .web import fetch, objects, page_data, resolve

STORES = {"jumbo": "https://www.jumbo.cl", "santaisabel": "https://www.santaisabel.cl"}
NOT_FOOD = {"Limpieza", "Mascotas", "Farmacia", "Cuidado Personal y Bebé", "Hogar, Juguetería y Librería",
            "Belleza y Cuidado Personal", "Hogar"}
DATA = pathlib.Path(__file__).parent.parent / "data"


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")


def plain(s):
    s = unicodedata.normalize("NFD", s.lower())
    return "".join(c for c in s if unicodedata.category(c) != "Mn")


def stem(w):
    return w[:-2] if w.endswith("es") and len(w) > 5 else w.rstrip("s")


def matches(term, name):
    """Every word is there, and the first one shows up at the start of the name."""
    n = plain(name).replace("yoghurt", "yogurt").replace("cous cous", "couscous")
    ws = [stem(w) for w in plain(term).split() if w != "de"]
    return all(w in n for w in ws) and any(x.startswith(ws[0]) for x in n.split()[:2])


def search(store, term):
    base = STORES[store]
    if store == "jumbo":
        return json.loads(fetch(base + "/api/catalog", {"fullText": term, "from": 0, "to": 40})).get("products", [])
    return from_page(fetch(base + "/busqueda?ft=" + urllib.parse.quote(term)))


def from_page(html):
    t = page_data(html)
    ps = [p for p in objects(t, '{"productId"') if "items" in p]
    for p in ps:
        p["categoryNames"] = resolve(t, p.get("categoryNames"))
        p["items"] = resolve(t, p["items"])
    return [p for p in ps if p["items"]]


def flatten(p, store, term, group):
    i = p["items"][0]
    return {
        "store": store, "sku": i.get("skuId"), "reference": p.get("reference"), "name": i.get("name"),
        "brand": p.get("brand"), "categories": p.get("categoryNames"), "group": group, "term": term,
        "price": i.get("price"), "list_price": i.get("listPrice"),
        "unit_price": i.get("ppumPrice"), "unit": i.get("ppumMeasurementUnit"),
        "stock": i.get("stock"), "url": f"{STORES[store]}/{p['slug']}/p", "captured_at": now(),
    }


def main(store, per_term=4, fill=False):
    path = DATA / f"products_{store}.jsonl"
    rows = [json.loads(l) for l in path.read_text().splitlines()] if fill else []
    seen, empty = {r["sku"] for r in rows}, []
    done = {r["term"] for r in rows}
    for group, terms in GROUPS.items():
        for t in terms:
            if t in done:
                continue
            n = 0
            for p in search(store, t):
                cats = set(p.get("categoryNames") or [])
                if not p.get("items") or p.get("isMarketplace") or cats & NOT_FOOD:
                    continue
                if group in CATEGORIES and not cats & CATEGORIES[group]:
                    continue
                r = flatten(p, store, t, group)
                if n < per_term and r["price"] and r["sku"] not in seen and matches(t, r["name"]):
                    seen.add(r["sku"]); rows.append(r); n += 1
            if not n:
                empty.append(t)
            print(store, t, n, flush=True)
    DATA.mkdir(exist_ok=True)
    path.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows))
    print("TOTAL", len(rows), "no results:", empty)


if __name__ == "__main__":
    main(sys.argv[1], fill="fill" in sys.argv[2:])
