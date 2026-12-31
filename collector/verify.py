"""Usage: python3 -m collector.verify {jumbo|santaisabel} [sample]
Reads the public page again and compares its price with the saved one."""
import json, random, sys, urllib.error
from .products import DATA
from .web import fetch, json_ld


def main(store, n=30):
    rows = [json.loads(l) for l in (DATA / f"products_{store}.jsonl").read_text().splitlines()]
    equal = checked = missing = 0
    for r in random.Random(7).sample(rows, min(n, len(rows))):
        try:
            html = fetch(r["url"])
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise
            missing += 1
            continue
        price = next((x["offers"].get("price") for x in json_ld(html) if x.get("@type") == "Product" and x.get("offers")), None)
        checked += 1
        equal += price == r["price"]
        if price != r["price"]:
            print("DIFFERENT", r["name"], "saved", r["price"], "page", price)
    print(f"{store}: {equal} of {checked} match; {missing} without a public page")


if __name__ == "__main__":
    main(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 30)
