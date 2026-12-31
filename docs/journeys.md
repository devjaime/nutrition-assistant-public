# Journeys

Every flow of the app, the backoffice, the CLI and the MCP server, step by step, as built today. [screens.md](screens.md), [tools.md](tools.md) and [backend.md](backend.md) hold the reference; what could come next is in [ideas.md](ideas.md).

| Who | Journeys |
|---|---|
| Family, on a phone | [1. First menu](#1-from-nothing-to-the-first-menu) · [2. Blood tests](#2-blood-tests) · [3. A day](#3-a-day-with-the-menu) · [4. Shopping](#4-weekly-shopping) · [5. Feeling unwell or eating something else](#5-feeling-unwell-or-eating-something-else) · [6. Pause](#6-a-one-minute-pause) · [7. Progress](#7-progress-and-sharing) · [8. Changes and a new menu](#8-something-changes-and-the-menu-is-rebuilt) · [9. Data and access](#9-data-and-access) · [15. Rewards](#15-rewards) · [17. Eating out](#17-eating-out-or-ordering-in) · [18. Budget](#18-a-budget-that-changes) · [19. Accounts](#19-an-account-for-each-person) · [20. Reminders](#20-reminders-from-rulo) · [22. Signing up](#22-signing-up-without-an-invitation) · [23. Plans](#23-the-free-plan-and-the-family-plan) |
| Whoever runs it | [10. Backoffice](#10-looking-at-the-backoffice) · [11. Administration](#11-changing-something-with-the-cli-or-mcp) · [12. Prices](#12-keeping-prices-up-to-date) · [16. Online trial](#16-putting-a-trial-online) · [21. Backups](#21-backups-and-restoring) |
| Whoever tests the engine | [13. CLI on files](#13-trying-a-household-in-the-terminal) · [14. MCP](#14-asking-claude) |

## The whole picture

```mermaid
flowchart LR
  subgraph People
    F([Family])
    A([Administrator])
    D([Developer or tester])
  end
  F --> APP[Phone app]
  A --> BO[Backoffice, read only]
  A --> CLI[CLI]
  A --> MCP[MCP server, from Claude]
  D --> CLI
  D --> MCP
  APP -->|household key, or an account online| API[Backend API]
  BO -->|admin key| API
  CLI -->|admin key| API
  MCP -->|admin key| API
  API --> DB[(Database)]
  API --> ENG[Menu engine]
  CLI -->|household files| ENG
  MCP -->|household files| ENG
  STORES[Supermarket sites] --> COL[Collector] --> CAT[Foods, products and recipes]
  CAT --> ENG
  STORES -->|daily price check| DB
  API -->|reminders| PHONE[Phones that asked for them]
```

The CLI and the MCP server work in two ways: directly on household files, without the backend, or on the backend through the administration operations.

How the family's journeys connect:

```mermaid
flowchart LR
  J1[First menu] --> J3[A day]
  J1 -.-> J2[Blood tests]
  J3 --> J4[Shopping]
  J3 --> J5[Feeling unwell or ate something else]
  J3 --> J6[Pause]
  J3 --> J7[Progress and sharing]
  J3 --> J15[Rewards]
  J15 --> J7
  J3 --> J17[Eating out]
  J3 --> J18[Budget]
  J20[Reminders] --> J3
  J17 --> J8
  J18 --> J8
  J2 --> J8[Rebuild the menu]
  J5 --> J8
  J4 -->|what is at home| J8
  J8 --> J3
```

## 1. From nothing to the first menu

**Who:** the person who organizes the food at home. **Ends with:** a 28-day menu, its cost and a grocery list.

```mermaid
flowchart TD
  W[Welcome] -->|I already have a key| K[Enter the key] --> HOME[Today]
  W -->|Start with my family| N[Family name]
  N --> B[Monthly budget]
  B --> C[Stores, how they cook, ready meals and orders per week]
  C -->|the household is created and the phone keeps its key| P
  subgraph P[Each person, up to 10]
    direction TB
    P1[Name, age, sex, weight and height] --> P2[Activity and goal, or no diet]
    P2 --> P3[Conditions and medication]
    P3 --> P4[Diet, allergies and foods they do not eat]
    P4 --> P5[Tastes and favorites] --> P6[Permission to use their data]
  end
  P --> L{Who eats at home}
  L -->|add another| P
  L -.->|optional| T[Blood tests]
  L -->|build the menu| E[The engine works, up to 40 seconds]
  E --> R{Could it build one?}
  R -->|yes| V[Days, dishes, monthly cost and notices] --> HOME
  R -->|no| X[Reasons, for each person] --> HOME
```

1. **Budget.** One amount for the whole household: supermarket, ready meals and delivery.
2. **Kitchen.** Which stores they use, and whether they cook one pot for everyone, share when possible or cook separately.
3. **Each person.** Someone who does not want a diet is added too, because their food counts in the budget. Under 18 there are no weight goals.
4. **Permission.** It keeps who gave it and when. Under 16 it has to come from a parent or guardian.
5. **The result.** It says how much is left, or how much is missing, and shows the health notices before the menu.

**When it goes differently**

- Some conditions need a professional's goals first, and with others no menu is built. That person is left out and the rest of the family still gets a menu. See [conditions](engine.md#conditions).
- If the budget is not enough, the menu is shown as over budget, with the amount missing.

## 2. Blood tests

**Who:** any member with a recent report. **Ends with:** confirmed values that adjust the meal guidelines.

```mermaid
sequenceDiagram
  actor P as Person
  participant A as App on the phone
  participant B as Backend
  participant E as Engine
  P->>A: PDF or photo, or types the values
  A->>A: Reads the file on the device
  A->>P: Values found, with the line they came from
  P->>A: Confirms each value and the date
  Note over A: The file is never uploaded
  A->>B: Only the confirmed values
  B->>E: Reads them again with the rest of the profile
  E-->>B: Goals, guidelines and notices
  B-->>A: How each value reads, and whether to see a doctor
  A-->>P: Result. It is not a diagnosis
```

- Values in other units are listed and left out. Impossible values are rejected.
- If nothing is recognized, the person types the values.
- If a value changes the guidelines, the app offers to rebuild the menu ([journey 8](#8-something-changes-and-the-menu-is-rebuilt)).

## 3. A day with the menu

**Who:** each member. **Ends with:** the meals of the day ticked.

```mermaid
flowchart TD
  O[Open the app] --> T[Today: the next meal, first]
  T --> W[Switch person]
  W --> T
  T --> R[See the dish]
  R --> R1[Ingredients to cook for everyone, or for one plate]
  R --> R2[Steps, minutes and portions per person]
  T --> M[I ate it]
  R --> M
  M --> Q{Four of four?}
  Q -->|no| T
  Q -->|yes| C[Celebration]
  T --> N[Notices about the menu]
  T --> MENU[Menu: any of the 28 days, by week]
  MENU --> R
```

- A dish can be cooked at home, bought ready or ordered from a restaurant the family saved.
- Future meals cannot be ticked. A tick can be undone.
- Without a connection, the app shows the last saved copy and says so.
- After day 28 the app offers a new menu, starting from what is left at home.

## 4. Weekly shopping

**Who:** whoever does the shopping. **Ends with:** a finished list and the real spending.

```mermaid
flowchart TD
  S[Shopping: the current week] --> L[List by store, with estimated prices]
  L --> A[Tick a product]
  L --> B[Tap it and write the price paid]
  A --> H[(Bought: counts as food at home)]
  B --> H
  B --> G[Spent and still to buy are updated]
  A --> G
  L --> C[Compare with buying everything in one store]
  L --> D[Add prices from a receipt]
  D --> E[(The family's own prices)]
  E --> F[The next menu uses them]
  H --> F
```

- The screen shows when each store was last checked ([journey 12](#12-keeping-prices-up-to-date)). A product whose price moved since the menu was built says so, and one with a made-up price is labeled as an example. The store has the last word on the price.
- Lider does not allow collecting its prices, so they come only from receipts the family types.
- Orders and family meals out of the week are shown apart from the list.

## 5. Feeling unwell or eating something else

**Who:** each member. **Ends with:** a log, and a gentler menu if it is needed.

```mermaid
flowchart TD
  T[Today] --> F[I do not feel well]
  T --> O[I ate something else]
  F --> R{A serious sign?}
  R -->|yes| U[Emergency care: call 131, SAMU]
  R -->|no| I{Uses insulin or similar?}
  I -->|yes| Z[Measure glucose now and follow the care team]
  I -->|no| H[Hungry or unwell on several days?]
  H -->|yes| S[Smaller calorie cut, or more food]
  H -->|not yet| K[Advice, and it is kept in the diary]
  O --> P[Amount, optional] --> Y[Nothing to make up for]
  Y -->|4 days or more in two weeks| S
  S --> Q{Do the calories change enough?}
  Q -->|yes| B[Offers to rebuild the menu]
  Q -->|no| K
```

Two rules never change: hunger or discomfort never makes the menu smaller, and eating off plan is never made up for by eating less.

## 6. A one-minute pause

**Who:** each member. **Ends with:** the day's entry in the diary.

```mermaid
flowchart LR
  T[Today] --> B[Three breaths, they can be skipped] --> Q[Question of the day, writing is optional]
  Q --> M[Mood, from 1 to 5] --> D[(Diary)] --> P[Average mood in Progress]
```

One entry a day; writing again replaces it. Locally, anyone with the household key can read it. Online, only the person, unless they chose to share.

## 7. Progress and sharing

**Who:** each member. **Ends with:** seeing the way so far and, if they want, a picture to share.

```mermaid
flowchart TD
  P[Progress] --> V[Day, week, month or year]
  V --> A[Meals done, days in a row, mood and a message]
  V --> W[Weight, with the first target]
  P --> D[Diary: read or delete entries]
  P --> K[Write down the weight] --> W
  P --> S[Share]
  S --> C[Pick a color, and whether to include name and weight change]
  C --> I[Picture drawn on the phone]
  I --> X[Any app on the phone, or save it]
```

- The picture never includes conditions, tests, symptoms or diary text.
- Weight is hidden for people under 18 and for anyone with an eating disorder.
- With 5 weigh-ins over 14 days, the engine starts using the trend to correct its energy estimate.

## 8. Something changes and the menu is rebuilt

**Who:** anyone in the family. **Ends with:** a new 28-day menu that starts today.

```mermaid
sequenceDiagram
  actor F as Family
  participant A as App
  participant B as Backend
  participant E as Engine
  F->>A: Changes the budget, a person, the stores, the dishes they order...
  A->>B: Saves the change
  B->>B: Would the menu be different?
  B-->>A: Menu outdated
  A-->>F: Something changed. Rebuild the menu
  F->>A: Rebuild
  A->>B: New plan
  B->>B: What is at home = bought - eaten, or what the family corrected
  B->>E: Household, prices and what is at home
  E-->>B: 28 days, purchases, cost and notices
  B-->>A: The new menu replaces the current one
```

- **What is at home** can be corrected by hand in Family. That correction wins over the calculation.
- **Dishes they order** are typed by the family with price and calories. Anyone with an allergy, a condition or a special diet only gets them if the family confirms it is safe.

## 9. Data and access

**Who:** whoever holds the household key.

```mermaid
flowchart LR
  F[Family] --> K[Use it on another phone: copy the key]
  F --> D[Download my data]
  F --> O[Sign out: this phone forgets everything]
  F --> P[Delete a person] --> M[Their data and the menus that held it are deleted]
  F --> X[Delete the family] --> Z[Everything is deleted for good]
  O -->|key lost| A[An administrator issues a new key]
```

The key works like a password: whoever has it sees and changes everything about that household. Online there are accounts instead, see [journey 19](#19-an-account-for-each-person).

## 10. Looking at the backoffice

**Who:** the administrator. **Ends with:** knowing what is going on, and the exact command to change it.

```mermaid
flowchart TD
  K[Admin key] --> H[Overview: families, menus running, over budget, prices by store]
  H --> F[Families] --> F1[One family: people, budget, menu and notices]
  H --> M[Menus] --> F1
  H --> S[Spending: estimated and actual]
  H --> P[Products] & A[Foods] & R[Recipes]
  H --> D[Daily prices: last check and what moved]
  H --> L[Activity: the last 200 changes]
  F1 --> C[Copy the command]
  S --> C
  P --> C
  A --> C
  R --> C
  D --> C
  C --> T[[Terminal or Claude]]
  T -->|refresh| H
```

It only shows. Conditions, tests, weights and diaries are left out on purpose, and the activity log keeps neither names of people nor health data.

## 11. Changing something with the CLI or MCP

**Who:** the administrator. The CLI and the MCP server share one list of operations and go through the same rules.

```mermaid
sequenceDiagram
  actor A as Administrator
  participant T as CLI or Claude (MCP)
  participant B as Backend
  participant L as Activity log
  A->>T: An operation, with a household name or id
  T->>B: Looks up the name
  alt It deletes something
    T-->>A: Asks to confirm (--yes, or confirmed in MCP)
    A->>T: Yes
  end
  T->>B: The operation, with the admin key
  B->>B: Checks the data
  B->>L: What was done, by whom and when
  B-->>T: The result, or what to fix
  T-->>A: Answer in English or Spanish
```

| To... | CLI: `./assistant admin ...` | MCP tool |
|---|---|---|
| Look | `overview`, `household`, `plan`, `spending`, `budget`, `prices`... | `admin_read` |
| Bring in a household from a file | `import_household` | `admin_import_household` |
| Create or change | `create_household`, `add_person`, `create_plan`, `set_budget`, `sync_prices`... | `admin_write` |
| Replace a lost key | `new_key` | `admin_write` |
| Delete | `delete_household`, `delete_person`, `remove_recipe`... | `admin_delete` |

If two households share a name, it asks for the id. An operation that needs data shows an example when it is missing.

## 12. Keeping prices up to date

**Who:** the backend, once a day while it runs, and whoever runs the project. **Ends with:** current prices, and the family knowing when each store was last checked.

```mermaid
flowchart TD
  T[Every day from 6:00 in Chile, or sync_prices] --> R{Does robots.txt allow it?}
  R -->|no| X[That store stops until the next day]
  R -->|yes| O[Opens each product page, one request per second]
  O -->|the store refuses| X
  O --> Q{What does the page say?}
  Q -->|a price| P[(Price of the day, in the database)]
  Q -->|sold out or gone| G[Left out of new menus, unless it is the only one for its food]
  Q -->|3 times higher or lower, or unreadable| U[Not used, reported as unclear]
  P --> S[Shopping: last checked, and what went up or down]
  P --> B[Backoffice: Daily prices]
  P --> N[Next menu]
```

- It covers Jumbo and Santa Isabel. Lider does not allow it, so its prices come from receipts.
- The current menu keeps the prices it was built with. The list shows the new one next to each product.
- If the computer was off at 6:00, the check runs when the backend starts. One that was cut off goes on where it stopped.
- The online trial cannot run the check by itself. A computer connected to its database has to do it, see [deploy.md](deploy.md). That setup has not been tried yet.

The starting catalog, with foods, recipes and the first prices, is still collected by hand:

```mermaid
flowchart LR
  J[Jumbo: public API] --> C
  S[Santa Isabel: public pages] --> C
  C[Collector, one request per second] -->|blocked| STOP[It stops]
  C --> D[(data/)]
  D --> V[Compare a sample with the store]
  D --> B[Build the tables] --> E[(local-data/catalog/)]
  U[USDA nutrients] --> B
  O[Our own foods and recipes] --> B
  E --> N[Next menu]
  DAY[Daily check] --> N
  AD[Price changed by the administrator] --> N
  RE[Receipts, Lider included] --> N
```

See [data.md](data.md) for the commands and the rules.

## 13. Trying a household in the terminal

**Who:** a developer, a tester or a nutritionist reviewing the rules. It works on files and does not need the backend.

```mermaid
flowchart TD
  L[households: what there is] --> N[new: copy an example]
  N --> G[goals: what each person needs]
  G --> P[plan: cost, nutrition and notices]
  P --> W[week, day, shopping: the details]
  P --> X[explain: why someone can or cannot eat a dish]
  P --> C[compare: before and after, nothing saved]
  C -->|convinced| S[change: save it] --> G
  P --> K[check: computes the plan again and looks for failures]
  K --> R[random: the same with made-up households]
  R -->|seed that fails| R1[Repeat that seed] --> K
```

`check` and `random` end with code 2 when they find a failure, so they also work in scripts.

## 14. Asking Claude

**Who:** anyone with Claude and this repository on their computer.

```mermaid
sequenceDiagram
  actor P as Person
  participant C as Claude
  participant M as MCP server
  participant E as Engine
  P->>C: What if we spend less on food?
  C->>M: compare, with the new budget
  M->>E: Two plans, before and after
  E-->>M: Cost, goals met and notices
  M-->>C: The difference, nothing saved
  C-->>P: What changes, with the health notices as they come
  P->>C: Save it
  C->>M: change_household
  M-->>C: Saved, with the new goals
  C-->>P: Done
```

The engine runs on the computer, but what Claude reads becomes part of the conversation. For tests, use the made-up examples.

## 15. Rewards

**Who:** each member who wants them. **Ends with:** a reason to come back tomorrow, whatever today was like.

```mermaid
flowchart TD
  D[A meal, from the menu or not] --> P[Points]
  B[A pause] --> P
  P --> L[Levels]
  D --> G{Goals of the day, up to three}
  B --> G
  G -->|each one met| P
  A[Anything logged] --> S[Streak]
  S -->|every 7 days logged| V[A saver, up to 2]
  M[A missed day] --> Q{Is there a saver?}
  V --> Q
  Q -->|yes| S
  Q -->|no| N[The streak starts again; points, levels and stickers stay]
  N -->|coming back| K[Stickers]
  D --> K
  B --> K
  S --> K
  U[Logs feeling unwell] --> R[No goals that day, and the streak stays]
```

- Eating less, weighing in and losing weight give no points, goals or stickers.
- People in a family are not ranked against each other.
- They are off for anyone with an eating disorder, and each person can hide them on their device.
- Nothing extra is stored: they are worked out from the logs. The rules are in [screens.md](screens.md#rewards).

## 16. Putting a trial online

**Who:** the administrator. **Ends with:** a made-up family that can be opened from any phone.

```mermaid
sequenceDiagram
  actor A as Administrator
  participant N as Neon
  participant V as Vercel
  participant F as Family's phone
  A->>N: Creates the database
  A->>V: Imports the repository and adds the three secret variables
  V->>V: Builds the screens and one private function
  A->>N: Creates the made-up family from the terminal
  N-->>A: The link for its first account, shown once
  A->>F: Hands over the link
  F->>V: Creates the account and opens the app
  V->>N: Reads and saves
  Note over F,V: Nobody can create a household from the app
```

It is for made-up data only until the owner approves real data. The steps are in [deploy.md](deploy.md) and [security.md](security.md).

## 17. Eating out or ordering in

**Who:** a family that wants to have lunch out or order in at the weekend. **Ends with:** the money set aside, and a menu that makes room for it.

```mermaid
flowchart TD
  F[Family: Eating out and ordering in] --> A[Eat out or order in, day, lunch or dinner]
  A --> C[1 to 4 times a month, and the total for the family each time]
  C --> R[Rebuild the menu]
  R --> E[That cost comes out of the budget first]
  E --> H[The rest of the food at home is chosen with what is left]
  H --> Q{Does it all fit?}
  Q -->|yes| Y[How much each meal could cost at most, on average]
  Q -->|no| N[The amount that would fit, or fewer times]
  N --> A
  Y --> D[That day, Today shows the meal out instead of a recipe]
  D --> W[Write down what was really paid]
  W --> S[(Spending of the month)]
```

- Nobody gets a dish cooked at home for that meal, so nothing is bought for it.
- What each person eats there is unknown. It counts as 40% of their energy for the day, always marked as an estimate.
- Anyone with a condition, an allergy or a special diet gets a reminder to ask what the dish contains. With insulin, the estimate must not be used for doses.
- Many meals out leave less for the food at home and can make someone miss a goal. The menu says which one; it does not remove the outing.
- A meal out that was not planned can be written down too.

Prices from Rappi or Uber Eats are not read. The reasons are in [engine.md](engine.md#restaurant-food).

## 18. A budget that changes

**Who:** whoever looks after the money. **Ends with:** a budget for each month, and what is left of this one.

```mermaid
flowchart TD
  F[Family: Monthly budget] --> L[Left this month: supermarket, meals out and delivery]
  F --> M[Pick this month or a coming one]
  M --> A[New amount]
  A --> Q{For how long?}
  Q -->|from that month on| G[It becomes the usual budget]
  Q -->|only that month| O[Then it goes back to the usual]
  G --> C{Does it change the days of the current menu?}
  O --> C
  C -->|yes| R[Offers to rebuild the menu]
  C -->|no| K[It waits for its month]
  F --> P[Months that went by: spent, and what was left or missing]
```

- What was spent is what the family ticked in Shopping plus the meals out they wrote down. A product ticked without a price counts at its estimate.
- A menu that crosses two months uses the average of its 28 days.
- Months that already went by cannot be changed. A change can be undone.
- The administrator does the same with `budget`, `set_budget` and `remove_budget` ([journey 11](#11-changing-something-with-the-cli-or-mcp)).

## 19. An account for each person

**Who:** the family, when the app is online. On your own computer the household key still opens everything. **Ends with:** each person entering with their own email, and deciding who sees their health data.

```mermaid
flowchart TD
  A[The administration creates the household and hands over a link] --> O[It opens the first account, which manages the family]
  O --> C[Recovery code, shown once]
  C --> W[Says which person they are and who sees their data]
  W --> F[Family: Who can enter]
  F --> Q{How old is the person?}
  Q -->|under 16| N[No account: who manages the family keeps their data]
  Q -->|16 or older| I[A link that works once, for 7 days]
  I --> P[Reads what is kept and gives their own permission]
  P --> S{Who sees my health data?}
  S -->|only me, the usual choice| X[Private]
  S -->|my family too| Y[The family looks, and only the person changes it]
```

- There is no email service: people hand over the links themselves. A site can also open sign-up or let people enter with Google ([journey 22](#22-signing-up-without-an-invitation)).
- Everyone in the household always sees names, menus with portions, and what each person cannot eat. It is needed to cook.
- Whoever manages the family can invite, cancel a link and let someone else manage it too. That does not let them see private health data.
- The backoffice shows no health data. Whoever runs the site keeps the encryption key and could technically read it; the app says so before asking for permission.

When the password is lost, or someone wants to leave:

```mermaid
flowchart LR
  L[Forgot the password] --> R{Has the recovery code?}
  R -->|yes| NP[Chooses a new password and gets a new code]
  R -->|no| AD[The administration makes a link: reset_access] --> NP
  M[My account] --> CP[Change password: other devices are signed out]
  M --> SH[Change who sees my data]
  M --> D[Delete my account] --> G[The person, their logs and the menus that hold a copy are deleted]
```

Encrypted backups can hold deleted data for up to 30 more days. The rules and the limits are in [security.md](security.md). No security professional or lawyer has reviewed them.

## 20. Reminders from Rulo

**Who:** each member who wants them. **Ends with:** a phone that says when it is time to eat, shop, renew the menu or pause.

```mermaid
flowchart TD
  T[Today or Family: reminders] --> P[Whose reminders, on this phone]
  P --> K[Which ones, at what time, and whether to name the dish]
  K --> B{Does the phone allow notifications?}
  B -->|no| H[Nothing is sent]
  B -->|yes| S[(This phone is saved)]
  S --> C[At each time the backend checks]
  C --> U{How is the person today?}
  U -->|logged a serious symptom| Z[Silence for the day]
  U -->|feels unwell| M[Only the meals, with a calmer text]
  U -->|nothing logged| Q{Is there something to say?}
  M --> Q
  Q -->|meal already ticked, or nothing left to buy| N[Nothing is sent]
  Q -->|yes| R[Rulo writes, once a day for each reminder]
  R --> A[Opens the app where it belongs]
```

- The text never has names, conditions, medication, weight or tests, and it does not say that the family is eating out. The name of the dish is off unless the person asks for it.
- He never scolds: nothing about lost streaks, missed meals or weighing in.
- On iPhone the app has to be added to the Home Screen first. Everywhere it needs HTTPS or `localhost`.
- Online, a scheduled function checks every half hour from 7:00 to 22:30 in Chile and can run up to 15 minutes late. Signing out stops the reminders on that phone.
- Delivery to real phones has not been tried yet.

## 21. Backups and restoring

**Who:** the administrator of the online app. **Ends with:** a copy that only the data key can open, and proof that it works.

```mermaid
sequenceDiagram
  actor A as Administrator
  participant G as GitHub, every night
  participant N as Neon
  participant C as Administrator's computer
  A->>A: Makes the data key and saves it in a password manager
  A->>N: Creates a role that can only read
  A->>G: Adds that connection and the public key
  G->>N: Reads the tables
  G->>G: Seals one file and keeps it 30 days
  A->>C: Downloads a file and checks it
  C-->>A: Every value opens, nothing is saved
  opt Something was lost
    A->>C: Restores into an empty database
    Note over A,C: Everyone signs in again
  end
```

- Backups are off until the two values are added in GitHub.
- Losing the data key means losing the data and the backups. Nobody can recover them.
- Up to a day of changes can be lost. The steps are in [security.md](security.md#backups).

## 22. Signing up without an invitation

**Who:** anyone of 18 or older, where the site opened sign-up. It is off by default. **Ends with:** a new household and its first account.

```mermaid
flowchart TD
  W[Welcome: Start with my family] --> N[Family name, budget and kitchen]
  N --> A{How will they enter?}
  A -->|email and password| E[Types them]
  A -->|Google, where it is set up| G[Google confirms the email]
  E --> C[Says they are 18 or older and accepts how the data is used]
  G --> C
  C --> H[(The household and its first account)]
  H -->|with a password| R[Recovery code, shown once]
  H -->|with Google| P[Each person of the family]
  R --> P
  P --> M[First menu]
```

Entering with Google later:

```mermaid
flowchart TD
  B[Continue with Google] --> Q{What does the app know?}
  Q -->|that Google account is connected| IN[Enters]
  Q -->|the same email, with a password| PW[Enters with the password and connects Google in My account]
  Q -->|nothing, and sign-up is open| NEW[Makes a new household]
  Q -->|nothing, and sign-up is closed| INV[Needs an invitation]
```

- Google only gives the email. It does not get anything about the family, and no Google token is kept.
- An email typed by hand is not checked, because there is no email service.
- Who only uses Google has no password or recovery code. They confirm with Google again before deleting something, and can create a password.
- At most 30 households can be made in 24 hours. The page `/privacy` says what is kept and who to write to.

The administrator turns each part on with the variables in [security.md](security.md#open-sign-up-and-google).

## 23. The free plan and the Family plan

**Who:** whoever manages the family, where the online site turned the plans on. They are off by default and nobody is charged. **Ends with:** knowing what is included, and trying the rest for 30 days.

```mermaid
flowchart TD
  H[The household] --> F[Free plan: 2 people, three days of menu, one supermarket]
  F --> X[Something outside the free plan]
  X --> S[The app says what the Family plan adds]
  S --> T{Trial already used?}
  T -->|no| P[30 days of the Family plan, without a card]
  T -->|yes| K[Stays on the free plan: it cannot be bought yet]
  P -->|ends by itself| F
  AD[The administration gives the plan: give_plan] --> FA[Family plan, with or without an end]
  FA -->|its date, or end_plan| F
```

- **Always free:** allergies, health notices, blood tests, goals, what each person logs, reminders, rewards, and downloading or deleting the data.
- Going back to the free plan deletes nothing. People over the limit stay, with their menu.
- A change in health data always allows a new menu.
- On your own computer everything is included.

What each plan has is in [plans.md](plans.md).
