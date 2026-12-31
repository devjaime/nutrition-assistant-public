"""Usage: python3 -m collector.nutrition file.jsonl
Adds barcode, ingredients, warning seals and nutrition facts by reading each product page."""
import json, pathlib, re, sys, urllib.error
from .web import fetch, json_ld, page_data

KEYS = {"Energía": "kcal", "Proteínas": "protein_g", "Grasas Totales": "fat_g", "Grasas Saturadas": "saturated_g",
        "Hidratos de Carbono": "carbs_g", "Azúcares totales": "sugars_g", "Fibra": "fiber_g", "Sodio": "sodium_mg"}


def number(s):
    m = re.search(r"\d+(?:[.,]\d+)?", s or "")
    return float(m[0].replace(",", ".")) if m else None


def read(html):
    t = page_data(html)
    d = {"gtin": None, "ingredients": None, "seals": [], "per_100": {}}
    for x in json_ld(html):
        if x.get("@type") == "Product":
            d["gtin"] = x.get("gtin")
            for q in (x.get("subjectOf") or {}).get("mainEntity", []):
                if "ingredientes" in q["name"]:
                    d["ingredients"] = q["acceptedAnswer"]["text"]
    i = t.find('"nutritionalTableList":[')
    if i >= 0:
        for f in json.JSONDecoder().raw_decode(t, i + 23)[0]:
            for k, v in KEYS.items():
                if f["key"].startswith(k) and "kj" not in f["key"].lower():
                    d["per_100"][v] = number(f.get("gramsMilliliters"))
    i = t.find('"nutritionalFlags":[')
    if i >= 0:
        d["seals"] = json.JSONDecoder().raw_decode(t, i + 19)[0]
    return d


def main(file):
    path = pathlib.Path(file)
    rows = [json.loads(l) for l in path.read_text().splitlines()]
    save = lambda: path.write_text("".join(json.dumps(x, ensure_ascii=False) + "\n" for x in rows))
    for n, r in enumerate(rows):
        if "per_100" not in r:
            try:
                r.update(read(fetch(r["url"])))
            except urllib.error.HTTPError as e:
                if e.code != 404:
                    raise
                r.update(per_100={}, page="missing")
            if n % 10 == 9:
                save()
                print(n + 1, flush=True)
    save()
    print("with nutrition facts:", sum(r["per_100"].get("kcal") is not None for r in rows), "of", len(rows))


if __name__ == "__main__":
    main(sys.argv[1])
