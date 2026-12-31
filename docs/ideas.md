# Ideas

Nothing here is built or promised. Each idea says which [journey](journeys.md) it improves and what it depends on.

```mermaid
flowchart LR
  NOW[Family pilot] --> TRUST[Trust: nutritionist and lawyer review, accounts, encryption] --> OPEN[Open to other families] --> PAY[Free and paid plans]
  NOW --> EASY[Easier every day: receipts, reminders, voice]
  EASY --> OPEN
```

## In progress

Being built in separate pull requests, each with its own documentation:

- Rewards for steady habits.
- Budget set aside for eating out or ordering at the weekend, and a budget that can change over time.
- Daily price updates, showing when each store was last checked.

## Before opening it to other families

| Idea | Journey | Depends on |
|---|---|---|
| A nutritionist reviews the rules with [the cases](cases.md), and the app shows who and when | 1, 2, 5 | Finding the professional |
| Accounts with email, access recovery and separate permissions per member, so a diary can be private | 6, 9 | Choosing the login service |
| Encryption of health data, backups and limits on attempts | 9, 11 | Hosting |
| Consent texts and data requests reviewed under Law 21.719 | 1, 9 | A lawyer |
| Written permission from the supermarkets to use their data | 12 | Cencosud, Walmart Chile |

## Easier every day

| Idea | Journey | Depends on |
|---|---|---|
| Read a supermarket receipt from a photo, on the phone, confirming each line as with blood tests | 4 | Trying it with real receipts |
| Swap one dish for another of similar cost and nutrition, without rebuilding the month | 3 | Engine: change one meal and its purchases |
| "I have this in the fridge": dishes for what is about to expire | 3, 8 | Expiry dates for what is at home |
| Reminders to defrost, soak legumes or shop | 3, 4 | Notifications, which need HTTPS |
| Cook once for several days, with a two-hour Sunday plan | 3 | Engine: batches and how long they keep |
| Send the list to the store's cart | 4 | Jumbo publishes a cart link; to be tried |
| Large text and reading aloud for older people | 3 | Testing with them |

## Better health support

| Idea | Journey | Depends on |
|---|---|---|
| A one-page summary for the medical appointment: menus, weight and tests | 2, 7 | What professionals want to see |
| A professional's access to set goals and see progress, with the person's permission | 1, 10 | Accounts and permissions |
| Trends across several blood tests | 2 | Nutritionist or doctor review |
| Follow other conditions, such as kidney disease | 1 | Potassium and phosphorus data, and a specialist |

## Free and paid

A possible split, to be tested with real families. Health notices, allergies and data deletion should always be free.

| Free | Paid |
|---|---|
| One household, weekly menu, shopping list | The whole month, several stores compared |
| Blood tests by hand | Reading reports and receipts from photos |
| Progress by week | Month and year, and the summary for the doctor |

## Fewer surprises for whoever runs it

- Run the tests on every pull request.
- A warning when a price moves more than usual, before it reaches a menu.
- Prices by district, if a store starts to publish them.
- More recipes, each tried by a family before it enters the menu.
