# Online: Vercel and Neon

The screens are files on Vercel and the backend is one Vercel function in São Paulo (`gru1`). The data is in Neon Postgres, also in São Paulo.

**Made-up data only, until the owner approves real data.** Accounts, privacy, encryption and backups are in [security.md](security.md).

## What is published

`npm run build:online` writes `.vercel/output`. Only the screens in `static/` can be downloaded. The function, with the engine and the store prices inside, is private: a household sees only the products in its own list.

- Nobody can create a household from the app, unless you open sign-up ([security.md](security.md#open-sign-up-and-google)). The administration creates it and hands over a link that opens its first account.
- `/backoffice` opens for anyone, but shows nothing without the admin key.
- A household can build 12 menus in 24 hours.
- Search engines are asked not to index the site.

- A second function sends the reminders every half hour, from 7:00 to 22:30 in Santiago. It has no public address. On the free plan Vercel may run it up to 15 minutes late. Each run wakes the database for about five minutes, some 20 of the 100 compute hours Neon gives a month.

## Set it up

1. Create a Neon project in AWS São Paulo (`aws-sa-east-1`) and copy the **pooled** connection string.
2. Import this repository in Vercel. `vercel.json` already sets the build.
3. Add these variables in Vercel, only for **Production**, as sensitive. Previews then have no database.

| Variable | Value |
|---|---|
| `DATABASE_URL` | The pooled Neon connection string |
| `NUTRITION_ADMIN_KEY` | 32 characters or more, for example from `openssl rand -hex 32`. Shorter or missing: the administration is off |
| `NUTRITION_DATA_KEY` | From `npm run keys`. Save it in a password manager first: without it the data is lost. Missing: the site answers 503 |

Tables are created on the first request. Each push to `main` publishes again.

## Use it

```
DATABASE_URL=... NUTRITION_DATA_KEY=... npm run example:online     # one made-up family; prints the link for its first account
NUTRITION_BACKEND=https://the-site NUTRITION_ADMIN_KEY=... ./assistant admin overview
```

**Prices.** The function stops after each answer, so it cannot make the ten minute daily check. A computer can do it: `DATABASE_URL=... NUTRITION_DATA_KEY=... npm run backend` checks the stores once a day and saves the prices in the online database. Until then the app says that prices were not checked yet.

Run the first one from a clean clone. A lost link cannot be read again: `./assistant admin new_key` makes a new one. If the household already has accounts, the link opens one more that manages it, and the household sees that in Who can enter.

Deploy from GitHub or a clean clone, never from a folder with real households in it.

## Before real data

- The steps in [security.md](security.md): the data key, the backups and one restore that worked.
- A decision on publishing store prices to people outside the family.
