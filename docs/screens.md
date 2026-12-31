# App and backoffice

Two sets of screens served by the backend, in English and Spanish, light and dark. They are plain files in `dist/web`, built from `web/` by `npm run build`, and take all their data from the API.

```
npm run demo         # http://127.0.0.1:4700 with made-up households; it prints a link for each one
npm run backend      # http://127.0.0.1:4600 with your own data
```

| Address | What it is | Key |
|---|---|---|
| `/` | The app, for a phone | The household key. Creating a family in the app gives it one |
| `/backoffice` | Households, menus, spending, catalog, daily prices and activity | The admin key, in `local-data/admin-key` (`demo` in the demo) |

A link such as `/#key=...` signs in directly. Whoever has the link has the household, so treat it as a password.

Online there are accounts instead: that link opens the first one, `/#invite=...` opens another person's, and each one sees what [security.md](security.md) says. Try it with `npm run demo -- --accounts`.

## The app

1. **Family**: name, monthly budget, stores and how they cook.
2. **Each person**: body, activity and goal, conditions and medication, allergies, tastes, and consent.
3. **Blood tests**: a PDF, a photo or by hand. The file is read on the device and is never uploaded. The person has to confirm every value before it is saved.
4. **Menu**: 28 days with cost, notices, recipes and goals.
5. **Shopping**: weekly list by store, ticked with the price paid, and prices from a receipt typed by hand. It shows when each store was last checked, prices that moved since the menu was built, and which ones are examples.
6. **Feelings and meals off plan**: serious symptoms lead to an emergency number, never to a menu change. Feeling unwell or hungry never makes the menu smaller.
7. **Reflection**: a breathing pause, one question and a mood.
8. **Progress**: day, week, month and year, with a picture to share. The picture never includes conditions, tests, symptoms or diary text, and weight only if the person turns it on.
9. **Budget**, inside Family: what is left this month, and the budget of the coming ones.
10. **Eating out and ordering in**, inside Family: weekend meals to set money aside for, how much each could cost, and what was really paid.

The notice that no nutritionist has reviewed the rules stays visible.

## Rewards

A streak, points, levels, three goals a day and 12 stickers, in Today and Progress. The rules are in `engine/rewards.ts`. They reward habits and never the body:

- A meal gives 10 points, a pause 10 and each goal 5. A meal off plan counts the same as one from the menu. Up to four meals a day count.
- Eating less, weighing in and losing weight give no points, goals or stickers.
- Anything logged keeps the streak. Every 7 days with something logged earn a saver, up to 2, which covers a missed day by itself.
- Losing the streak takes no points, levels or stickers. Coming back has its own sticker.
- After logging that they feel unwell, the person has no goals that day and keeps what they earned. The app does not celebrate then.
- People in a family are not ranked against each other.
- They are off for people with an eating disorder, and anyone can hide them on their device.

They are worked out from the logs each time, so unticking a meal takes back what it gave. No professional has reviewed these rules either.

## Rulo and the reminders

Rulo is the mascot: a cat with a raccoon's mask, drawn in `web/mascot.tsx` with five poses. An original character, so it can go with the public code. He speaks on Today, and sends notifications to the phones that turn them on, in Today or in Family.

- Each phone gets the reminders of one person and has its own times: the four meals, shopping, the end of the menu and the pause.
- A meal already ticked is not announced, nor is shopping with nothing left to buy. A person without a menu gets no meal reminders.
- The text never has names, conditions, medication, weight or tests, because others can read a locked phone. The name of the dish is off unless the person asks for it.
- He invites and never scolds: no lost streaks, no missed meals, no reminder to weigh in. After logging feeling unwell only the meals stay, with a calmer text; after a serious symptom, nothing that day.
- On iPhone, notifications need the app added to the Home Screen. On any phone they need HTTPS or `localhost`.

The rules and texts are in `engine/reminders.ts`. After changing the drawing, `node web/icons/mascot.mjs` makes the notification pictures again.

## On a phone

Start with `HOST=0.0.0.0 npm run demo` (or `backend`). It prints the address to open from the same Wi-Fi. That connection is not encrypted: use it only on a network you trust.

Browsers only allow installing the app and opening it offline over HTTPS or on `localhost`, so over Wi-Fi it works as a page. The share button downloads the picture where the phone cannot share files.

The app keeps the key and the last copy of the household, menu and list in the browser, to show them without a connection. Signing out deletes them from that device.

## The backoffice

It only shows. Each page gives the CLI command that makes the change, ready to copy; see [tools.md](tools.md). It does not show conditions, tests, weights or diaries.

## Changing the screens

`node web/build.mjs --watch` rebuilds on every change; reload the page to see it. Text is written in both languages next to each other with `t("English", "Español")`. Colors and type are in `web/tokens.css`.

The content security policy blocks every other site, so fonts, the PDF reader and the photo reader (Tesseract, Spanish data) are served from here. Photo reading was tried only with made-up reports.
