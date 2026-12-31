"""Usage: python3 -m collector.recipes [how many]
Saves title, ingredients, tags and link. It does not copy steps or photos."""
import datetime, json, re, sys, urllib.parse
from .products import DATA
from .web import fetch, json_ld

TAGS = "pollo,pescado,garbanzos,lentejas,porotos,arroz,quinoa,verduras,ensalada,pavo,sopa,pastas,vegetariano,vegano,desayuno,carne,huevo,atún".split(",")


def main(limit=70):
    urls = {}
    for t in TAGS:
        html = fetch("https://www.jumbo.cl/recetas/buscar?tag=" + urllib.parse.quote(t))
        for u in dict.fromkeys(re.findall(r"/recetas/[a-z0-9_]{8,}", html)):
            urls.setdefault(u, []).append(t)
        print(t, len(urls), flush=True)
    # Take turns between tags, for variety
    queues = {t: [u for u, ts in urls.items() if ts[0] == t] for t in TAGS}
    order = [q[i] for i in range(60) for q in queues.values() if i < len(q)]
    rows = []
    for u in order:
        if len(rows) >= limit:
            break
        for x in json_ld(fetch("https://www.jumbo.cl" + u)):
            if x.get("@type") == "Recipe" and len(x.get("recipeIngredient") or []) >= 3:
                rows.append({"title": x["name"], "ingredients": x["recipeIngredient"], "tags": urls[u],
                             "portions": x.get("recipeYield"), "source": "Jumbo.cl", "url": "https://www.jumbo.cl" + u,
                             "captured_at": datetime.date.today().isoformat()})
        print(len(rows), u, flush=True)
    (DATA / "recipes.jsonl").write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows))


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 70)
