# Accounts, privacy, encryption and backups

How health data is looked after when the app is online. No security professional or lawyer has reviewed this.

## Accounts

Online, people enter with an email and a password or, where it is set up, with Google. There is no email service, so links are handed over by people and nobody checks an email typed by hand.

| Moment | What happens |
|---|---|
| A new household | The administration creates it and gets a link, `/#key=...`. It opens **one** account, the one that manages the household, and stops working |
| A new household, where sign-up is open | Anyone of 18 or older makes it with their first account, after accepting `/privacy`. At most 30 in 24 hours. **Off by default** |
| Another person, 16 or older | Who manages the household makes a link for that person in Family, Who can enter. It works once, for 7 days. The person reads what is kept, gives their own permission and chooses who sees their data |
| Under 16 | No account. Who manages the household keeps their data, with the permission of the mother, father or guardian |
| A forgotten password | The recovery code, shown once when the account is created. Without it, `./assistant admin reset_access` makes a link |

- Passwords have 12 characters or more and are kept with scrypt. Codes, links and sessions are kept only as hashes.
- The session is a cookie that scripts cannot read. It lasts 30 days without use, 180 at most. Changing the password closes the others. Reminders reach a phone only while its account is signed in there.
- In 15 minutes: 10 attempts per email and 40 per address.

### Google

The browser goes to Google and comes back with a code that the server exchanges (OpenID Connect, with PKCE). No Google script runs in the app, it only asks for the email, and no Google token is kept: just a tag of the account's id.

- The way back only works in the browser that started, for 10 minutes.
- An account made with a password never opens with Google just because the email is the same: emails typed by hand were not checked. The person enters with the password and connects Google in My account.
- Recovering the password disconnects Google, in case someone else had connected theirs. It can be connected again.
- Who only uses Google has no password or recovery code. Before deleting something, they confirm with Google again. They can create a password too. If they lose their Google account without one, only the administration can make a link for them.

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

### Open sign-up and Google

Both are off until these variables exist in Vercel, for Production. Publish again after changing them.

| Variable | Value |
|---|---|
| `NUTRITION_CONTACT` | The email people can write to about their data. It is shown to everyone in `/privacy`. Sign-up stays closed without it |
| `NUTRITION_SIGN_UP` | `open` lets anyone make a household. Anything else keeps it by invitation |
| `NUTRITION_SITE` | The address of the app, such as `https://the-site.example` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From the steps below. The secret as sensitive |

1. In the [Google Auth Platform](https://console.cloud.google.com/auth/overview) make a project and press Get started: the name of the app, a support email, audience **External**, a contact email.
2. In Clients, create one of type **Web application**. Leave JavaScript origins empty and add one redirect URI: `https://the-site.example/google/return`, exactly.
3. Copy the id and the secret straight into Vercel. Never into the repository or a chat.
4. In Audience, press **Publish app**. Only the email is requested, so there is no review and no limit of users. Google shows the app's name and logo only after a brand check, which needs a domain of your own; until then people see the address.

With Google set up and sign-up closed, Google still works for people who already have an account or an invitation.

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
- No second factor, and no email to warn of a new sign in or to check an address. Where sign-up is open, it tells whether an email already has an account.
- Households nobody uses are not deleted by themselves.
- Someone who knows an email can block its sign in for 15 minutes at a time.
- Review by a security professional, and by a lawyer for Chile's Law 21.719.
