# Backend

Stores households, builds menus with the same engine as the CLI and keeps track of purchases. It also serves the [app and the backoffice](screens.md). It listens only on this computer unless you change `HOST`.

```
npm install          # the first time, with Node 22.18 or newer
npm run backend      # http://127.0.0.1:4600
```

Data stays in `local-data/`, which git ignores. It is Postgres running inside the program ([PGlite](https://pglite.dev)), so there is no database to install. Health data is encrypted, but the key is in the same folder: anyone who can open it can read everything.

| Variable | Use |
|---|---|
| `DATABASE_URL` | A real Postgres, such as Neon. Tables are created on their own. The tests pass on PGlite and Postgres 16; Neon has not been tried yet |
| `PORT`, `HOST` | Address. By default 4600 and 127.0.0.1. `HOST=0.0.0.0` lets a phone on the same Wi-Fi open it |
| `NUTRITION_DATA_KEY` | Encrypts health data. Needed with `DATABASE_URL`; otherwise one is created in `local-data/data-key` |
| `NUTRITION_ADMIN_KEY` | Admin key. Without it, one is created in `local-data/admin-key` |
| `NUTRITION_PLANS` | `on` turns on the limits of the free [plan](plans.md), only in the online version. Without it, everything is included |
| `NUTRITION_DATA` | Another folder for the local data |
| `NUTRITION_CATALOG` | Another folder with foods, prices and recipes. By default `local-data/catalog/` if it exists, see [data.md](data.md) |

## Try it by hand

```
curl -s localhost:4600/households -H 'content-type: application/json' -d '{"name":"Test","lang":"en","settings":{"monthlyBudget":300000}}'
# keep the "key" in the answer: it is not shown again
K=paste-the-key-here
curl -s localhost:4600/people -H "authorization: Bearer $K" -H 'content-type: application/json' -d '{"profile":{"name":"Ana","age":38,"sex":"female","weightKg":66,"heightCm":162,"activity":"low"},"consent":{"grantedBy":"Ana"}}'
curl -s -X POST localhost:4600/plan -H "authorization: Bearer $K"
curl -s localhost:4600/today -H "authorization: Bearer $K"
```

## Languages

Each household has a `lang`, `en` or `es`. A request can ask for another one with `?lang=en`, `?lang=es` or the `Accept-Language` header. `?lang=all` returns every text as `{ "en": ..., "es": ... }`, for screens that switch language without asking again. Errors are translated too.

## Household routes

They need `Authorization: Bearer <household key>`, except `POST /households` and `GET /health`.

| Method and route | What it does |
|---|---|
| POST `/households` | Creates the household and returns its key |
| GET, PATCH, DELETE `/household` | See it, change name, language, settings or pantry, delete everything |
| GET `/household/data` | Copy of everything saved |
| POST `/people`, PATCH and DELETE `/people/{id}` | Members. Adding one needs consent, and a guardian's for those under 16 |
| POST `/people/{id}/labs` | Values already confirmed |
| POST `/people/{id}/logs` | How they feel or what they ate off plan. Says whether to rebuild the menu |
| DELETE `/people/{id}/logs/{log}` | Undo a log |
| POST `/people/{id}/weigh-ins` | Weight on a day |
| PUT `/people/{id}/meals/{date}/{meal}` | Tick a meal as eaten, or untick it |
| POST `/people/{id}/reflections`, DELETE `/people/{id}/reflections/{date}` | The day's reflection, one a day, with a mood from 1 to 5 |
| GET `/people/{id}/history` | What the person logged in the last 400 days |
| GET `/people/{id}/progress?period=week` | Progress of the `day`, `week`, `month` or `year`. Weight is left out for minors and eating disorders |
| GET `/people/{id}/rewards` | Streak, points, level, goals of the day and stickers. Worked out from the logs, nothing extra is stored |
| POST `/plan`, GET `/plan` | Create or rebuild from today, and see the current one |
| GET `/today` | Today's meals |
| GET `/purchases/{week}`, PUT `/purchases/{week}/{food}` | List, and tick as bought with its actual price |
| GET `/spending` | Actual against estimated spending |
| GET `/budget` | The budget of each month, what was spent, planned family meals and meals out |
| PUT, DELETE `/budget/{month}` | Change the budget from a month on, or only that month with `"once": true`, and undo it |
| POST `/eating-out`, DELETE `/eating-out/{id}` | What a meal out or an order cost |
| GET `/prices` | When each store's prices were last checked, and how that check went |
| POST `/prices` | Own price, for example from a Lider receipt |
| GET `/foods` | Food ids and names |
| GET `/subscription`, POST `/subscription/trial` | Which [plan](plans.md) the household has, and start its trial |
| GET `/reminders/key` | Public key a browser needs to turn on notifications |
| PUT `/people/{id}/reminders` | Turns them on for a phone, with its times, or changes them |
| POST `/reminders/off`, `/reminders/test` | Forgets a phone, or sends it a test, one a minute |

## Admin routes

They need `Authorization: Bearer <admin key>`. The CLI and the MCP server use these, see [tools.md](tools.md). The backoffice uses only the GET routes.

| Method and route | What it does |
|---|---|
| GET `/admin/overview` | Counts, prices by store and date, spending and recent activity. Feeds the home screen |
| GET `/admin/households` | Households with people, budget and current plan |
| GET `/admin/plans`, `/admin/spending` | Current plans and spending of every household |
| GET `/admin/activity` | What was changed, when, and by household or admin |
| GET `/admin/foods`, `/admin/products`, `/admin/recipes` | Catalog lists. Filters: `q`, `food`, `store`, `meal`, `limit` |
| GET, PUT, DELETE `/admin/{foods,products,recipes}/{id}` | See, create or change, and take out |
| POST `/admin/{foods,products,recipes}/{id}/restore` | Undo the changes |
| GET `/admin/prices` | The last check of each store and the prices that changed |
| POST `/admin/prices/check` | Starts a check now. `?store=jumbo` checks one store |
| POST `/admin/households` | Creates a household |
| PUT, DELETE `/admin/households/{id}/subscription` | Give the Family plan without charge, or end it |
| POST `/admin/households/{id}/key` | New key; the old one stops working |
| any `/admin/households/{id}/...` | Any household route on that household: `/plan`, `/people`, `/purchases/1`, `/data`... |

The activity log keeps the operation and ids, not names or health data.

## How it behaves

- **Rebuilding the menu** subtracts what is left at home: what was ticked as bought minus what the plan says was eaten. If the household corrects its pantry, that correction wins.
- **Deleting a person** also deletes the menus, because they hold a copy of their data. The pantry is kept.
- **The scale** corrects the energy estimate with 5 weigh-ins over 14 days or more, only for the time they ate with these menus.
- **Daily prices**: while the backend runs, it checks the prices of Jumbo and Santa Isabel once a day, from 6:00 in Chile, or when it starts if that day's check is missing. The rules are in [data.md](data.md). `NUTRITION_PRICE_CHECK=off` turns it off.
- **A new price** applies to the next menu. The current list keeps the price the menu was built with and shows the new one next to it.
- **Catalog changes** apply to the next menu. Plans already built do not change.

- **Reminders** are checked every minute while the backend runs. Each one goes out once a day per phone, with a second try within 50 minutes. The server only writes to the push services of Google, Apple, Mozilla and Microsoft. The pair of keys that signs them is made the first time and stays sealed in the database (`app_keys`). A new household key, or deleting the person, forgets the phones. With accounts, a phone gets them while it is signed in.

## Online: accounts instead of the household key

With `accounts` (the online function, or `npm run demo -- --accounts`) the same household routes use the session cookie, and each person gets what [security.md](security.md) says. `/admin/households/{id}/...` then answers without health data.

| Method and address | What it does |
|---|---|
| GET, POST, DELETE `/session` | Who is in, sign in, sign out. In a local backend GET says `accounts: false` |
| POST `/link` | What a link is for, before using it |
| POST `/accounts` | Creates an account with a link. Returns the recovery code once |
| POST `/sign-up` | Where it is open: a household and its first account, in one step |
| POST `/google`, GET `/google/return` | The address of Google to enter, and the way back, which always ends in the app |
| POST `/account/google`, `/account/google/confirm`, `/account/google/remove` | Connects Google, confirms with it who the person is, disconnects it |
| POST `/accounts/recover`, `/accounts/reset` | New password, with the code or with a link |
| GET `/accounts` | Who has an account and who has a link waiting |
| POST `/account/password`, `/account/code`, `/account/delete` | Changes the password, gives a new code, deletes the account. They ask for the password |
| PUT `/account/sharing`, `/account/person` | Who sees my data; which person I am |
| POST `/invitations`, DELETE `/invitations/{person}` | Makes or cancels a link. Only who manages the household |
| PUT `/accounts/{id}/role` | `owner` or `member` |
| POST `/household/delete` | Deletes the household, with the password |
| POST `/admin/households/{id}/accounts/{account}/reset` | A link for who lost the password and the code |

