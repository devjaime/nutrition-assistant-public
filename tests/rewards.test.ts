import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, progress } from "../engine/progress.ts";
import { rewards, streakOf, type RewardHistory } from "../engine/rewards.ts";
import { MEALS } from "../engine/types.ts";
import { catalog } from "../tools/households.ts";

const today = "2027-01-15", ago = (n: number) => addDays(today, -n), none: RewardHistory = { weighIns: [], meals: [], logs: [], reflections: [] };
const lunches = (...ns: number[]) => ns.map((n) => ({ date: ago(n), meal: "lunch" as const })), range = (a: number, b: number) => Array.from({ length: a - b + 1 }, (_, i) => a - i), all = new Set(range(400, 0).map(ago));
const sticker = (h: RewardHistory, id: string) => rewards(h, today, all).stickers.find((s) => s.id === id)!;

test("streak: savers are earned, cover missed days and run out", () => {
  const s = (...ns: number[]) => streakOf(new Set(ns.map(ago)), today);
  assert.deepEqual([s(2, 1, 0).streak, s(2, 1).streak, s(3, 2).streak, s().streak], [3, 2, 0, 0], "today does not break it until it ends");
  const week = s(...range(9, 3), 1, 0); assert.deepEqual([week.streak, week.savers, [...week.saved]], [9, 0, [ago(2)]]);
  assert.equal(s(...range(9, 3), 0).streak, 1, "one saver does not cover two days");
  assert.equal(s(...range(40, 0)).savers, 2); assert.deepEqual(s(9, 8, 1, 0).back, [ago(1)]); assert.equal(s(...range(20, 10), 0).best, 11);
  assert.equal(progress({ weighIns: [], logs: [], reflections: [], meals: lunches(...range(9, 3), 1, 0) }, "week", today, all).streak, 9, "progress shows the same streak");
});
test("points: a meal off plan counts the same, and the body never gives points", () => {
  const p = (h: Partial<RewardHistory>) => rewards({ ...none, ...h }, today, all).points;
  assert.equal(p({ meals: lunches(0) }), p({ logs: [{ date: today, kind: "off_plan" }] }));
  assert.equal(p({ weighIns: [{ date: today }, { date: ago(1) }] }), 0);
  assert.equal(p({ meals: MEALS.map((meal) => ({ date: today, meal })) }), p({ meals: MEALS.map((meal) => ({ date: today, meal })), logs: Array(9).fill({ date: today, kind: "off_plan" }) }), "logging more than four meals adds nothing");
  assert.ok(!JSON.stringify(rewards(none, today, all).stickers.map((s) => [s.how, s.name])).match(/weigh|kilo|calor|peso/i));
});
test("feeling unwell keeps the streak, rests the goals and takes nothing away", () => {
  const good = { ...none, meals: lunches(0), reflections: [{ date: today }] }, points = (h: RewardHistory) => rewards(h, today, all).points;
  assert.equal(points(good), points({ ...good, logs: [{ date: today, kind: "headache" }] }));
  const h = { ...none, meals: lunches(2, 1, 0) }, before = rewards(h, ago(0), all), after = rewards({ ...h, meals: lunches(2, 1), logs: [{ date: today, kind: "headache" }] }, today, all);
  assert.deepEqual([after.streak, after.resting, after.goals], [3, true, []]); assert.equal(before.resting, false);
});
test("goals: the third changes each day, and without a menu there is only the pause", () => {
  assert.equal(new Set(range(2, 0).map((n) => rewards(none, ago(n), all).goals[2].id)).size, 3);
  assert.deepEqual(rewards(none, today, new Set()).goals.map((g) => g.id), ["pause"]);
  const r = rewards({ ...none, meals: MEALS.map((meal) => ({ date: today, meal })), reflections: [{ date: today, note: "x" }] }, today, all);
  assert.ok(r.goals.every((g) => g.have === g.need)); assert.equal(r.pointsToday, 65);
});
test("stickers and levels", () => {
  assert.equal(sticker({ ...none, meals: lunches(1), logs: [{ date: ago(2), kind: "off_plan" }] }, "next_one").earnedOn, ago(1));
  assert.equal(sticker({ ...none, meals: lunches(...range(9, 0)) }, "streak_7").earnedOn, ago(3)); assert.equal(sticker({ ...none, meals: lunches(9, 8, 1) }, "came_back").earnedOn, ago(1));
  assert.deepEqual([sticker({ ...none, meals: lunches(...range(9, 0)) }, "meals_50").have, sticker(none, "first_meal").earnedOn], [10, null]);
  assert.deepEqual([rewards(none, today, all).level.number, rewards({ ...none, meals: lunches(...range(9, 0)) }, today, all).level.number], [1, 2]);
  for (const s of rewards(none, today, all).stickers) assert.ok(catalog.foods[s.food], s.food);
});
test("they are off for people with an eating disorder", () => {
  const r = rewards({ ...none, meals: lunches(1, 0) }, today, all, { off: true });
  assert.deepEqual([r.available, r.streak, r.points, r.goals, r.stickers], [false, 0, 0, [], []]);
});
