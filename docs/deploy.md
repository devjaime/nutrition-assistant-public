# Online: Vercel and Neon

The screens are files on Vercel and the backend is one Vercel function in São Paulo (`gru1`). The data is in Neon Postgres, also in São Paulo.

**Trial with made-up data only.** Real health data must not go in until the list at the end is done.

## What is published

`npm run build:online` writes `.vercel/output`. Only the screens in `static/` can be downloaded. The function, with the engine and the store prices inside, is private: a household sees only the products in its own list.

- Nobody can create a household from the app. The administration creates it and hands over the key.
- `/backoffice` opens for anyone, but shows nothing without the admin key.
- A household can build 12 menus in 24 hours.
- Search engines are asked not to index the site.

## Set it up

1. Create a Neon project in AWS São Paulo (`aws-sa-east-1`) and copy the **pooled** connection string.
2. Import this repository in Vercel. `vercel.json` already sets the build.
3. Add these variables in Vercel, only for **Production**, as sensitive. Previews then have no database.

| Variable | Value |
|---|---|
| `DATABASE_URL` | The pooled Neon connection string |
| `NUTRITION_ADMIN_KEY` | 32 characters or more, for example from `openssl rand -hex 32`. Shorter or missing: the administration is off |

Tables are created on the first request. Each push to `main` publishes again.

## Use it

```
DATABASE_URL=... npm run example:online     # one made-up family; prints its key
NUTRITION_BACKEND=https://the-site NUTRITION_ADMIN_KEY=... ./assistant admin overview
```

**Prices.** The function stops after each answer, so it cannot make the ten minute daily check. A computer can do it: `DATABASE_URL=... npm run backend` checks the stores once a day and saves the prices in the online database. Until then the app says that prices were not checked yet.

Run the first one from a clean clone. A lost household key cannot be read again: `POST /admin/households/{id}/key` makes a new one.

Deploy from GitHub or a clean clone, never from a folder with real households in it.

## Before real data

- Accounts with email and access recovery, and separate administrators.
- Encrypted health data. Neon encrypts its disks, but whoever has the connection string can read everything.
- Backups kept outside Neon. The free plan can only go back 6 hours.
- Limits per address on attempts, beyond the ones Vercel applies.
- A decision on publishing store prices to people outside the family.
