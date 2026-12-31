# How the engine decides

The engine is deterministic: the same data gives the same plan. It does not use AI. The rules live in `engine/` and are tested in `tests/engine.test.ts`.

**Status: no nutritionist has reviewed it yet.** [cases.md](cases.md) has cases ready for that review.

## Goals per person

| What | Rule | Source |
|---|---|---|
| Resting energy, adults | Mifflin-St Jeor | [Validation study](https://pubmed.ncbi.nlm.nih.gov/23631843/) |
| Energy, under 18 | FAO/WHO/UNU equations | [FAO, ch. 4](https://www.fao.org/4/Y5686e/y5686e06.htm) |
| Activity factor | 1.5 / 1.75 / 2.0 | [FAO, ch. 5](https://www.fao.org/4/Y5686e/y5686e07.htm). The value inside each range is our choice |
| Losing weight | Up to 500 kcal or 20% less. Never below resting energy, nor below 1,200 (women) or 1,500 kcal (men) | Our choice, to be reviewed |
| First weight target | 5% less | [AHA](https://newsroom.heart.org/news/new-high-blood-pressure-guideline-emphasizes-prevention-early-treatment-to-reduce-cvd-risk) and [ADA 2026, section 5](https://pmc.ncbi.nlm.nih.gov/articles/PMC12690188) |
| Fruit and vegetables, fiber, sodium, fats | 400 g, 25 g, under 2,000 mg, saturated up to 10% | [WHO](https://www.who.int/news-room/fact-sheets/detail/healthy-diet) |
| Protein | 0.83 to 1.2 g per kilo, by age and objective | Our choice, to be reviewed |

There are no weight change goals for people under 18 or underweight. With 5 weigh-ins over 14 days or more, the scale corrects the energy estimate, up to 15%.

## Conditions

They are in `engine/conditions.ts`. When a person has several, the strictest rule wins. Adding a condition means adding an entry.

| Condition | What changes | Source |
|---|---|---|
| Overweight | 14 g of fiber per 1,000 kcal | ADA 2026 |
| Prediabetes, or diabetes without insulin or medication that causes low blood sugar | Carbohydrates up to 45% of energy and even between days, 14 g of fiber per 1,000 kcal, saturated up to 10% | ADA 2026. The guideline sets no percentage: 45% is our choice, to be reviewed |
| High blood pressure | At most 2,000 mg of sodium, aiming for 1,500 | AHA (under 2,300, ideally 1,500) |
| High cholesterol | Saturated up to 6% | [AHA](https://www.heart.org/en/healthy-living/healthy-eating/eat-smart/fats/saturated-fats) |
| Celiac disease, lactose intolerance | No gluten; only lactose-free dairy (none with a milk allergy) | |
| Pregnancy, breastfeeding, other | No menu of their own until a professional's goals are entered | |
| Diabetes with insulin or medication that lowers blood sugar | Requires calories and carbohydrates per meal set by their care team | ADA 2026 |
| Kidney disease, eating disorder | No menu, not even with goals | The engine does not control potassium or phosphorus; counting calories can do harm |

## Blood tests

`engine/labs.ts` takes values the person has already confirmed. It drops impossible ones, those over a year old, and those of minors or pregnant people. It does not diagnose: it turns on meal guidelines and says when to see a doctor.

| Test | Turns on a guideline | Asks to see a doctor |
|---|---|---|
| Fasting glucose | 100 to 125 prediabetes, 126 or more diabetes | Under 70, 126 or more. The same day at 250 or more |
| HbA1c | 5.7 to 6.4 prediabetes, 6.5 or more diabetes | 6.5 or more |
| Total cholesterol, LDL | 200 or more, 100 or more | LDL of 190 or more |
| Triglycerides | Advice only, from 150 | 500 or more |
| Glomerular filtration | | Under 60, and no menu is built |

Glucose ranges: [ADA 2026, section 2](https://pmc.ncbi.nlm.nih.gov/articles/PMC12690183). Lipids: [MSD Manual, in Spanish](https://www.msdmanuals.com/es/hogar/multimedia/table/concentración-de-lípidos-deseable-en-los-adultos). The cut-offs 250 (glucose), 190 (LDL), 500 (triglycerides), 40 (HDL) and 60 (filtration) are our choice, to be reviewed.

## How the person feels

`engine/followup.ts` has two fixed rules: hunger or discomfort never leads to more restriction, and eating off plan is never compensated for. Two days of hunger raise the food; four remove the deficit. Red flag symptoms, or any discomfort in someone who uses insulin or other medication that lowers blood sugar, lead to asking for help instead of an adjustment. Low blood sugar symptoms: [NIDDK](https://www.niddk.nih.gov/health-information/diabetes/overview/preventing-problems/low-blood-glucose-hypoglycemia). The number of days is our choice, to be reviewed.

## Medications and unconfirmed facts

`medications` takes everyday names in English or Spanish (`engine/medications.ts`). The engine knows only three things about them: whether they can lower blood sugar too much on their own, one piece of food advice, and what to mention before losing weight. It does not check interactions. With insulin, sulfonylureas or glinides there is no menu without the care team's goals, even if someone says they do not use them. An unknown medication raises a notice and, with diabetes, stops the menu.

Sources: [medication that lowers blood sugar, MedlinePlus (Spanish)](https://medlineplus.gov/spanish/ency/article/000310.htm), [metformin, NHS](https://www.nhs.uk/medicines/metformin/).

`pending` keeps what the family has not confirmed. The plan repeats it until it is removed, next to what a professional must check.

## Menu and purchases

- One menu per person, chosen at once for the whole family, with real package prices and what is left over from one week to the next.
- `cooking` sets how costly it is to cook different dishes: shared, flexible or individual.
- `noDiet`: a regular diet. No nutrition or weight goals, but their food counts in the budget and their allergies are respected. It does not skip the conditions that need a professional.
- `tastes` (more meat, more vegetables, sweet...) and `favorites` (foods or dishes in the person's words, such as "french fries") tilt the menu. They weigh less than the goals, and never override allergies, conditions or budget.
- A favorite aims to appear some days a week: 3 for a food, 2 for red meat or fish, 1 for a dish. If it could not be included, the plan says so.
- Weekly variety: up to 4 main dishes with legumes (2 on a regular diet, 7 without meat), at least 5 with meat, chicken or fish (7 on a regular diet), up to 3 breakfasts on the same base, and main dishes that do not repeat. These are tendencies, not limits: a small budget meets fewer of them. The amounts are our choice, to be reviewed.
- If the budget is not enough, the plan says so and shows how much is missing. It is the cheapest plan found, not proof that no other exists.

## Budget over time and family meals

- `monthlyBudget` is the usual budget. `budgetChanges` changes it from a month on, or for one month with `once`. A menu that crosses two months uses the average of its 28 days.
- `familyMeals` sets aside money to eat out (`out`) or order in (`delivery`): day of the week, lunch or dinner, 1 to 4 times every 4 weeks, and the total for the family each time. Nobody gets a dish cooked at home for that meal, its cost comes out of the budget first, and the rest of the menu is chosen with what is left.
- The plan says how much each of those meals could cost on average without going over the budget. If they do not fit, it says so.
- What people eat there is unknown. It counts as 40% of each person's energy for the day with a typical restaurant split, always marked as estimated. That share is our choice, to be reviewed. With insulin, the plan says not to use the estimate for doses.
- Many meals out can make someone miss a goal, such as carbohydrates with diabetes. The plan names the goal; it does not remove the meal.

## Restaurant food

Rappi and Uber Eats prices are not read. [Uber's terms](https://www.uber.com/legal/terms/cl) forbid extracting data with programs, and its [official API](https://developer.uber.com/docs/consumer-delivery/introduction) needs approval. The API Rappi publishes is for merchants. So the family saves the dishes it already knows, with their price. If only the calories are known, the other nutrients are estimated and the dish is not offered to anyone with a health condition.

## Languages

Every text shown to a person is an `{ en, es }` pair (`engine/i18n.ts`), including foods, recipes and their steps. The type checker fails if one is missing. Store product names stay as the supermarket prints them.

## Health data

Chile's [Law 21.719](https://www.diariooficial.interior.gob.cl/publicaciones/2024/12/13/44023/01/2583630.pdf) applies from 15 October 2027, after the [extension in Law 21.855](https://arco.legal/diario/ley-21855-reforma-ley-21719/). It asks for explicit consent for sensitive data, and a parent's or guardian's consent for people under 16. A lawyer should review this before the app is opened to other families.

## Known limits

- Prices are online prices, not per district. Lider prices come only from receipts (`ownPrices`).
- Rebuilding a menu subtracts what was already bought only in the backend.
- Portions of ready meals are set in grams, not in closed packages.
- Watermelon and melon weights are our estimates.
