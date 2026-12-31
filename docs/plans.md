# Free and Family plans

Two plans, and nobody is charged yet. The limits are off unless the online site has `NUTRITION_PLANS=on`. On your own computer everything is always included. The rules are in `backend/plans.ts`.

| | Free | Family |
|---|---|---|
| Price, with VAT, for the whole household | $0 | An example: $1,000 a month or $10,000 a year |
| People | 2 | 10 |
| Menu in view | Today and the next two days | 28 days |
| New menu | Every 7 days, or when something about the family changes | Any time |
| Shopping list | The week they are in, one supermarket | The whole month, combining and comparing supermarkets |
| What was spent | | Yes |
| Progress | Day and week | Also month and year |

**Always free:** allergies, health notices, blood tests, goals, what each person logs, reminders and rewards, and downloading or deleting the data. The download holds everything, also the days of the menu the free plan does not show. A change in health data always allows a new menu.

## How it works

- The subscription belongs to the household. Whoever manages it can start the trial, and everyone sees which plan there is.
- The trial lasts 30 days, once per household, without a card. It ends by itself.
- Going back to the free plan deletes nothing. People over the limit stay, with their menu, but nobody else can be added. The next menu uses one supermarket: the first one the household chose, leaving Lider for last because its prices only come from receipts.
- The limits are applied by the server, which answers 402, not only by the screens.
- `subscriptions` holds the kind (`trial` or `gift`), its last day and whether the trial was used. No payment data.

```
./assistant admin give_plan --household family --data '{}'                       # without an end
./assistant admin give_plan --household family --data '{"until":"2027-06-30"}'
./assistant admin end_plan --household family --yes
```

To try it: `npm run demo -- --plans`, or `npm run demo -- --accounts --plans`.

Before turning it on, give the Family plan to the households that already use the app, or they go to the free one.
