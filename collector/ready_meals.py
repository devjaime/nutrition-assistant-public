"""Usage: python3 -m collector.ready_meals {jumbo|santaisabel}  Ready-made meals, by store category."""
import json, sys
from .products import DATA, STORES, flatten, from_page
from .web import fetch

PATHS = {
    "jumbo": ["experiencias-jumbo/comidas-preparadas/" + s for s in
              ("proteinas-y-acompanamientos", "entradas-y-ensaladas", "pascualinas-y-quiches", "humitas-y-pastel-de-choclo",
               "empanadas-y-sandwiches", "pizzas-y-focaccias")],
    "santaisabel": ["comidas-preparadas"],
}


def main(store):
    rows, seen, per_path = [], set(), 40 if store == "santaisabel" else 12
    for path in PATHS[store]:
        n = 0
        for p in from_page(fetch(f"{STORES[store]}/{path}")):
            if p.get("items") and n < per_path:
                r = flatten(p, store, path.split("/")[-1], "ready meal")
                if r["price"] and r["sku"] not in seen:
                    seen.add(r["sku"]); rows.append(r); n += 1
        print(path, n, flush=True)
    (DATA / f"ready_meals_{store}.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows))


if __name__ == "__main__":
    main(sys.argv[1])
