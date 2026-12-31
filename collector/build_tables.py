"""Usage: python3 -m collector.build_tables [folder with the USDA SR Legacy CSV files] [--out local-data/catalog]
Joins foods.txt, recipes.txt and the collected products into engine/data/*.json, or into the --out folder.
The first time it reads the USDA files and keeps only the foods in use, in engine/data/usda.json."""
import argparse, csv, json, pathlib, re, statistics, sys, unicodedata

ROOT = pathlib.Path(__file__).parent.parent
OUT = ROOT / "engine" / "data"
STORES = ("jumbo", "santaisabel")
USDA_ID = {"1008": "kcal", "1003": "protein", "1004": "fat", "1258": "saturated", "1005": "carbs", "1079": "fiber", "1093": "sodium"}
LABEL = {"kcal": "kcal", "protein_g": "protein", "fat_g": "fat", "saturated_g": "saturated",
         "carbs_g": "carbs", "fiber_g": "fiber", "sodium_mg": "sodium"}
KEYS = list(LABEL.values())
LACTOSE_FREE = {"semi_milk": "milk_lf", "yogurt": "yogurt_lf", "quesillo": "quesillo_lf", "gouda": "gouda_lf"}
# Product labels are in Spanish.
MILK = r"leche|lácte|queso|crema|mantequilla|suero|case[ií]n"
ALLERGENS = {"gluten": r"gluten|trigo|cebada|centeno|avena|sémola", "milk": MILK, "lactose": MILK,
             "egg": r"huevo|alb[uú]mina", "fish": r"pescado|at[uú]n|salm[oó]n|anchoa|merluza", "peanut": r"man[ií]\b", "soy": r"soya|soja",
             "tree_nuts": r"nue(z|ces)|almendra|avellana|pistacho|caj[uú]", "sesame": r"s[eé]samo|tahin"}
MEAT = r"carne|vacuno|pollo|cerdo|jam[oó]n|tocino|pavo|pepperoni|longaniza|chorizo|at[uú]n|salm[oó]n|pescado"
# Ready meals that work as a dish, their English name, and grams per portion when the package holds several.
READY_MEALS = [(r"pastel de choclo", "Corn pie (pastel de choclo)", 350), (r"pastel de papa", "Cottage pie (pastel de papa)", 350), (r"^lomo saltado", "Stir-fried beef (lomo saltado)", 380),
               (r"lasagna", "Lasagna", 320), (r"^gohan", "Gohan rice bowl", 380), (r"espagueti salsa", "Spaghetti with sauce", 380), (r"ravioles (carne|ricotta espinaca)", "Ravioli", 160),
               (r"tortilla papa la casona", "Potato omelette", 200), (r"^wok", "Wok", 220), (r"^pollo asado", "Roast chicken", 200)]
lines = lambda file: [l for l in (ROOT / "engine" / file).read_text().splitlines() if l.strip() and not l.startswith("#")]
both = lambda en, es: {"en": en, "es": es}


def read_usda(folder, names):
    base = next(pathlib.Path(folder).rglob("food.csv")).parent
    short = lambda d: d.split(" (Includes foods")[0]
    ids = {f["fdc_id"]: short(f["description"]) for f in csv.DictReader(open(base / "food.csv")) if short(f["description"]) in names}
    out = {d: {"fdc_id": i} for i, d in ids.items()}
    for f in csv.DictReader(open(base / "food_nutrient.csv")):
        if f["fdc_id"] in ids and f["nutrient_id"] in USDA_ID:
            out[ids[f["fdc_id"]]][USDA_ID[f["nutrient_id"]]] = float(f["amount"])
    return out


def grams(p, per_piece):
    """Net grams in the package; for canned food, the drained weight."""
    n = p["name"].lower()
    m = re.search(r"([\d.,]+) ?g drenado", n)
    if m:
        packs = re.search(r"(\d+) un\b", n)
        return float(m[1].replace(",", ".")) * (int(packs[1]) if packs else 1)
    q = p["price"] / p["unit_price"]
    q *= 0.5 if "mitad" in n else 0.25 if "1/4" in n else 1  # watermelon sold in parts
    if p["unit"] in ("kg", "lt"):
        return q * 1000
    if p["unit"] == "g":  # the site publishes the price per 10 g
        return q * 10
    m = re.search(r"([\d.]+) ?(g|kg)\b", n)
    if m:
        return float(m[1]) * (1000 if m[2] == "kg" else 1)
    return q * per_piece


def main(folder=None, out=OUT):
    out = pathlib.Path(out); out.mkdir(parents=True, exist_ok=True)
    prods = [json.loads(unicodedata.normalize("NFC", l)) for s in STORES for l in open(ROOT / f"data/products_{s}.jsonl")]
    rows = [[c.replace("\0", "|") for c in l.replace("\\|", "\0").split("|")] for l in lines("foods.txt")]
    usda_path = OUT / "usda.json"
    if folder:
        usda_path.write_text(json.dumps(read_usda(folder, {r[12] for r in rows}), ensure_ascii=False, indent=1))
    usda = json.loads(usda_path.read_text())
    foods, offers, notices = {}, [], []
    for id_, en, es, group, edible, weeks, allergens, origin, term, inc, exc, per_piece, source in rows:
        ps = [p for p in prods if p["term"] == term and re.search(inc, p["name"], re.I) and not (exc and re.search(exc, p["name"], re.I))]
        if source == "label":
            known = [p["per_100"] for p in ps if p["per_100"].get("kcal") is not None]
            n = {v: (statistics.median([c[k] for c in known if c.get(k) is not None]) if any(c.get(k) is not None for c in known) else None) for k, v in LABEL.items()}
            origin_note = f"median of {len(known)} labels"
        else:
            if source not in usda:
                notices.append(f"USDA has no '{source}'"); continue
            n = {k: usda[source].get(k) for k in KEYS}
            origin_note = f"USDA SR Legacy, FDC {usda[source]['fdc_id']}"
        missing = [k for k, v in n.items() if v is None]
        if missing:
            notices.append(f"{id_}: no {missing}, using 0")
        foods[id_] = {"id": id_, "name": both(en, es), "group": group, "edible": float(edible), "weeks": int(weeks),
                      "allergens": [a for a in allergens.split(",") if a], "origin": origin, "per100": {k: round(n[k] or 0, 2) for k in KEYS}, "source": origin_note}
        for p in ps:
            g = grams(p, float(per_piece))
            if p["stock"] and g > 0:
                offers.append({"id": f"{p['store']}-{p['sku']}", "food": id_, "store": p["store"], "name": p["name"], "grams": round(g), "price": p["price"], "url": p["url"], "capturedAt": p["captured_at"],
                               "allergens": [a for a, r in ALLERGENS.items() if re.search(r, p.get("ingredients") or "", re.I) and not (a == "lactose" and "sin lactosa" in p["name"].lower())]})
    recipes = []
    for l in lines("recipes.txt"):
        i, en, es, meal, mins, ing, steps_en, steps_es = [x.strip() for x in l.split("|")]
        recipes.append({"id": i, "name": both(en, es), "meal": meal, "minutes": int(mins), "steps": both(steps_en, steps_es),
                        "ingredients": {a: float(g) for a, g in (x.split() for x in ing.split(","))}})
    for s in STORES:
        for p in map(json.loads, open(ROOT / f"data/ready_meals_{s}.jsonl")):
            for pattern, en, portion in READY_MEALS:
                h = p["per_100"]
                if not re.search(pattern, p["name"], re.I) or any(h.get(k) is None for k in ("kcal", "protein_g", "fat_g", "saturated_g", "sodium_mg")) or not p["stock"]:
                    continue
                m = re.search(r"([\d.]+) ?g\b", p["name"])
                g = float(m[1]) if m else (p["price"] / p["unit_price"] * 1000 if p["unit"] == "kg" else 350)
                id_, text = f"prep_{s}_{p['sku']}", (p.get("ingredients") or "")
                al = [a for a, r in ALLERGENS.items() if re.search(r, text, re.I)] if text else ["unknown"]
                meat = re.search(MEAT, p["name"] + " " + text, re.I) or not text
                foods[id_] = {"id": id_, "name": both(f"{en}: {p['name']}", p["name"]), "group": "ready", "edible": 1, "weeks": 1, "allergens": al,
                              "origin": "meat" if meat else ("dairy" if "milk" in al else "egg" if "egg" in al else "plant"),
                              "per100": {v: h.get(k) or 0 for k, v in LABEL.items()}, "source": "product label"}
                offers.append({"id": f"{s}-{p['sku']}", "food": id_, "store": s, "name": p["name"], "grams": round(g), "price": p["price"], "url": p["url"], "capturedAt": p["captured_at"]})
                recipes.append({"id": id_, "name": both(f"{en} with salad ({p['name']})", f"{p['name']} con ensalada"), "meal": "lunch", "minutes": 15, "ready": True,
                                "ingredients": {id_: min(portion, g), "lettuce": 60, "tomato": 100, "olive_oil": 4},
                                "steps": both("Heat as the package says and serve with a lettuce and tomato salad.", "Calienta según el envase y acompaña con ensalada de lechuga y tomate.")})
                break
    # The same recipe with lactose-free dairy, only for people who do not tolerate lactose.
    for r in [r for r in recipes if LACTOSE_FREE.keys() & r["ingredients"].keys()]:
        recipes.append({**r, "id": r["id"] + "_lf", "lactoseFree": True, "steps": both(r["steps"]["en"] + " Use lactose-free dairy.", r["steps"]["es"] + " Usa lácteos sin lactosa."),
                        "ingredients": {LACTOSE_FREE.get(a, a): g for a, g in r["ingredients"].items()}})
    repeated = {r["id"] for r in recipes if sum(q["id"] == r["id"] for q in recipes) > 1}
    if repeated:
        raise SystemExit(f"Recipes with the same id: {sorted(repeated)}")
    for n, x in (("foods", foods), ("products", offers), ("recipes", recipes)):
        (out / f"{n}.json").write_text(json.dumps(x, ensure_ascii=False, indent=1))
    print(len(foods), "foods,", len(offers), "offers,", len(recipes), "recipes"); print("\n".join(notices))


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("folder", nargs="?"); args.add_argument("--out", default=OUT)
    main(**vars(args.parse_args()))
