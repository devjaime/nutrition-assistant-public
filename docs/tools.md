# CLI and MCP server

`npm install` builds both into `dist/`. The commands on households work on files and do not need the backend. The administration commands do.

## Terminal

```
./assistant help
./assistant plan family
./assistant day family 1 --recipes
./assistant explain family --person Tomas --dish tuna
./assistant compare prediabetes --data '{"household":{"monthlyBudget":350000}}'
./assistant new my-home --from family     # then edit households/my-home.json
./assistant search "french fries"          # which dishes there are for a taste
./assistant change my-home --data '{"people":{"Ana":{"favorites":["lentils","avocado"],"medications":["metformin"]}}}'
./assistant check my-home
./assistant random 200
```

`--lang en` or `--lang es` picks the language. Without it, `NUTRITION_LANG` or your system's language is used.

The examples are made up. Your households stay in `households/`, which git ignores. `check` and `random` end with code 2 if they find a failure.

Each random test has a seed. If seed 812 fails, `./assistant random 1 --seed 812` repeats it and `./assistant random --show 812` shows that household. It uses a short search: it checks rules and sums, not how good the menu is.

### What can be saved about each person

| Field | Example | What it does |
|---|---|---|
| `favorites` | `["lentils", "papas fritas"]` | Specific foods or dishes, in everyday English or Spanish. The plan shows how many days a week they appear and names the missing ones |
| `tastes` | `["meats", "sweet"]` | General tendency: vegetables, meats, fat, desserts, sweet, savory |
| `avoid` | `["pork"]` | Foods they do not eat, by id |
| `allergies` | `["milk"]` | Left out completely |
| `conditions` | `["lactose_intolerance", "prediabetes"]` | Rules in `engine/conditions.ts` |
| `medications` | `["metformin"]` | Food advice and low blood sugar risk. Does not check interactions |
| `objective`, `targetWeightKg` | `"lose"`, `80` | Weight loss is gradual: up to 500 kcal less a day, never below resting energy |
| `pending` | `["activity level"]` | Unconfirmed facts. The plan repeats them until they are removed |

## Administration

Everything is administered from here; the [backoffice](screens.md) only shows it. Start the backend first with `npm run backend`. It creates the admin key in `local-data/admin-key`, and the CLI and the MCP server read it from there.

```
./assistant admin                                              # all operations
./assistant admin overview
./assistant admin create_household --data '{"name":"Test","lang":"en","settings":{"monthlyBudget":400000}}'
./assistant admin import_household family --granted-by "Ana"   # copies examples/ or households/ into the backend
./assistant admin create_plan --household family
./assistant admin update_person --household family --person Ana --data '{"favorites":["lentils"]}'
./assistant admin progress --household family --person Ana --period month
./assistant admin rewards --household family --person Ana
./assistant admin mark_meal --household family --person Ana --date 2027-01-15 --meal lunch --data '{"done":true}'
./assistant admin budget --household family
./assistant admin set_budget --household family --month 2027-03 --data '{"amount":750000,"once":true}'
./assistant admin add_eating_out --household family --data '{"kind":"out","cost":42000}'
./assistant admin subscription --household family              # which plan it has
./assistant admin give_plan --household family --data '{"until":"2027-06-30"}'
./assistant admin sync_prices                                  # check the stores now
./assistant admin prices                                       # when each one was last checked, and what changed
./assistant admin products --food rice
./assistant admin save_product --id <product id> --data '{"price":1190}'
./assistant admin save_recipe --id stewed_lentils --data '{"minutes":45}'
./assistant admin restore_recipe --id stewed_lentils
./assistant admin remove_recipe --id stewed_lentils --yes
```

- `--household` and `--person` take a name or an id. Use the id when two share a name.
- Planned family meals are a household setting: `update_household` with `{"settings":{"familyMeals":[{"kind":"out","day":"sunday","meal":"lunch","times":2,"cost":45000}]}}`.
- An operation that needs `--data` shows an example when you leave it out.
- Changes to foods, products and recipes apply to the next menu of every household. They are kept in the database on top of the files in `engine/data/`, so `restore_...` undoes them.
- To use another server, set `NUTRITION_BACKEND` and `NUTRITION_ADMIN_KEY`.
- Against the online site, the operations do not show health data: reading a plan, history or export is refused, and writing answers only that it was done. `reset_access --household X --account <id>` makes a link for who lost the password and the code.

## Claude Code

Open Claude Code in this folder and accept the `nutrition-assistant` server from `.mcp.json`. To have it in every folder:

```
claude mcp add --scope user nutrition-assistant -- node /path/to/nutrition-assistant/dist/mcp.mjs
```

Then ask, for example: "build the plan for the prediabetes household and tell me which goals it misses", or "raise the price of rice to 1,500 and rebuild the menu".

Every tool takes `lang`. Without it, the answer is in Spanish, or in `NUTRITION_LANG`. Administration uses four tools: `admin_read`, `admin_write`, `admin_delete` and `admin_import_household`, with the same operations as the CLI.

The engine runs on your computer, but what Claude reads with these tools becomes part of the conversation. Use the examples for testing, and enter real health data only if you accept that.
