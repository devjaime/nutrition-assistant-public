# Accounts, privacy, encryption and backups

How health data is looked after when the app is online. No security professional or lawyer has reviewed this.

## Accounts

Online, people enter with an email and a password. There is no email service, so links are handed over by people.

| Moment | What happens |
|---|---|
| A new household | The administration creates it and gets a link, `/#key=...`. It opens **one** account, the one that manages the household, and stops working |
| Another person, 16 or older | Who manages the household makes a link for that person in Family, Who can enter. It works once, for 7 days. The person reads what is kept, gives their own permission and chooses who sees their data |
| Under 16 | No account. Who manages the household keeps their data, with the permission of the mother, father or guardian |
| A forgotten password | The recovery code, shown once when the account is created. Without it, `./assistant admin reset_access` makes a link |

- Passwords have 12 characters or more and are kept with scrypt. Codes, links and sessions are kept only as hashes.
- The session is a cookie that scripts cannot read. It lasts 30 days without use, 180 at most. Changing the password closes the others. Reminders reach a phone only while its account is signed in there.
- In 15 minutes: 10 attempts per email and 40 per address.

On your own computer (`npm run backend`) nothing changes: the household key still opens everything.

## Who sees what

| | The person | Rest of the household | Who manages it | Administration of the site |
|---|---|---|---|---|
| Name, menu with portions, shopping, budget, diet, allergies and foods to avoid | Yes | Yes | Yes | Names, budget and shopping |
| Weight, conditions, medication, tests, goals, diary, progress, health notices | Yes | Only if the person chose it | Only if the person chose it | No |
| The same, for someone **without** an account | | No | Yes, and can change it | No |

Sharing lets others look, never change. The rules are in `backend/privacy.ts`: a route without a rule is refused, and a test checks that every route has one.

Two limits to know: portions and diets let the household guess something about each person, and who runs the site holds the keys, so they could read the data outside the app. The app says so before asking for permission.

## Encryption

`NUTRITION_DATA_KEY` (32 bytes) is kept outside the database. Each household has its own random key, sealed with it. AES-256-GCM, tied to the row, so a value moved to another person does not open.

- **Sealed:** profiles, consent, weights, tests, logs, reflections, menus, settings, household names and emails.
- **Readable by whoever can open the database:** ids, dates, which meals were ticked, what was bought, prices from receipts, the activity (what was done and when, without names), and which phones get reminders and at what time.

Losing the key means losing the data and the backups, and nobody can recover them. On your own computer the key is in `local-data/data-key`, next to the data: it does not protect from someone who can open that folder.

Phones keep a readable copy of the last screens, to work without a connection. Signing out deletes it.

## Turn it on

**Set `NUTRITION_DATA_KEY` before publishing this version.** Without it the site answers 503.

1. `npm run keys` prints the data key and the public key of the backups. Save the data key in a password manager.
2. In Vercel add `NUTRITION_DATA_KEY`, only for Production, as sensitive.
3. Publish. The first request seals what was already saved, in one transaction. There is no way back to an earlier version of the code with that database.
4. Links that were already handed over open the first account of their household.

## Backups

`.github/workflows/backup.yml` runs every night. It makes one file that only the data key can open, and GitHub keeps it for 30 days. Sessions, invitations, attempts and the phones that get reminders are left out.

1. In the Neon SQL editor, a role that can only read. Choose the password there:

   ```sql
   create role backup login password '...';
   grant usage on schema public to backup;
   grant select on all tables in schema public to backup;
   alter default privileges in schema public grant select on tables to backup;
   ```
2. In GitHub, Settings, Secrets and variables, Actions: the secret `BACKUP_DATABASE_URL` (the direct connection string, with that role) and the variable `BACKUP_PUBLIC_KEY`.
3. Run the workflow once by hand, download the file and check it:

   ```
   NUTRITION_DATA_KEY=... npm run restore -- <file>           # opens every value, saves nothing
   NUTRITION_DATA_KEY=... DATABASE_URL=... npm run restore -- <file> --into   # into an empty database
   ```

Repeat the check every few months. After restoring, everyone signs in again, and anything deleted since that backup has to be deleted again.

### What the free plans do not cover

Checked on 2026-12-31. Look at [Neon](https://neon.com/pricing) and [GitHub](https://docs.github.com/en/billing/concepts/product-billing/github-actions) before deciding.

- Neon Free goes back 6 hours. Between that and the nightly file, up to a day of changes can be lost.
- Neon Launch is paid by use, with no minimum: it can go back up to 7 days and make scheduled snapshots. Neon's own example for a small project is about US$16 a month.
- If GitHub's free minutes run out, backups stop until the next month. One a night uses few.

## Export and delete

- **Download my data**: what that person can see, as JSON.
- **Delete my account**: the account, the person, everything they logged and the menus that hold a copy.
- **Delete the family**: everything, with every account. Both ask for the password.
- Backups can hold deleted data for up to 30 more days. Neon's own history, 6 hours.

## Still missing

- One admin key for the whole administration, without separate administrators.
- No second factor, and no email to warn of a new sign in.
- Someone who knows an email can block its sign in for 15 minutes at a time.
- Review by a security professional, and by a lawyer for Chile's Law 21.719.
