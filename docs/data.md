# Prices and recipes

This repository comes with **example prices**: one or two generic products per food, with rounded amounts that do not belong to any store, and generic ready meals. They are enough to try the app and run the tests, not to shop with.

Real prices are collected on your own computer and stay there. What the stores publish belongs to them, so git ignores it.

The recipes are our own, in `engine/recipes.txt`, with foods from `engine/foods.txt`. Foods without a label, such as fruit and fresh meat, take their nutrients from USDA SR Legacy.

## Use real prices

Run these commands from the root of the repository. Check first that each site still allows it.

Python 3.10 or newer, without dependencies.

```
python3 -m collector.products jumbo          # or santaisabel
python3 -m collector.ready_meals jumbo
python3 -m collector.recipes
python3 -m collector.nutrition data/products_jumbo.jsonl
python3 -m collector.verify jumbo            # compares a sample with the product pages
python3 -m collector.build_tables --out local-data/catalog   # joins data/, foods.txt and recipes.txt
```

## Where the app takes its prices from

1. `local-data/catalog/`, if it exists. Git ignores it, so real prices can be used without publishing them. `NUTRITION_CATALOG` picks another folder.
2. If not, the example prices in `engine/data/`. Do not run `build_tables` without `--out`: it would put store data in a folder that git does not ignore.

Restart the backend after changing them. On top of either one go the changes made by the administrator and each family's receipts.

`build_tables` needs the folder with USDA SR Legacy only when a new USDA food is added.

A single price or recipe can also be changed without collecting again: see administration in [tools.md](tools.md).

## Collection rules

- One request per second per site. On a 401, 403 or 429 it stops: blocks are not bypassed.
- Jumbo: its `ai.txt` allows extraction with attribution. The API in its `openapi.json` is used.
- Santa Isabel: its `robots.txt` excludes `/api/`, so only the public pages are read.
- Lider: it blocks robots, so it is not collected. Its prices come from the family's receipts.
- Recipe steps and photos are not copied.

## Pending

- The published price does not say which store or district it belongs to. It is treated as an estimated online price.
- Confirm commercial use of the data with Cencosud in writing.
