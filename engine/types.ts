import type { Text } from "./i18n.ts";

export const NUTRIENTS = ["kcal", "protein", "fat", "saturated", "carbs", "fiber", "sodium"] as const;
export type Nutrient = (typeof NUTRIENTS)[number];
export type Nutrition = Record<Nutrient, number>;
export type Meal = "breakfast" | "lunch" | "dinner" | "snack";
export const MEAL_NAMES: Record<Meal, Text> = { breakfast: { en: "breakfast", es: "desayuno" }, lunch: { en: "lunch", es: "almuerzo" }, dinner: { en: "dinner", es: "cena" }, snack: { en: "snack", es: "colación" } };
export const MEALS: Meal[] = ["breakfast", "lunch", "dinner", "snack"];

export interface Food {
  id: string; name: Text; group: string; edible: number; weeks: number;
  allergens: string[]; origin: "plant" | "dairy" | "egg" | "meat" | "fish";
  per100: Nutrition; source: string;
}
export interface Product { id?: string; food: string; store: string; name: string; grams: number; price: number; url: string; capturedAt: string; allergens?: string[]; /** A made-up price, for trying the app. */ sample?: boolean }
export interface Recipe {
  id: string; name: Text; meal: Meal; minutes: number;
  ingredients: Record<string, number>; steps: Text; ready?: boolean;
  /** Version with lactose-free dairy. Only offered to people who do not tolerate lactose. */
  lactoseFree?: boolean;
  /** A restaurant dish (delivery or pickup) saved by the family. Ordered whole: fixed portion and price. */
  order?: { price: number; restaurant: string; app?: string; nutrition: Nutrition; produce: number; estimated: boolean; forPeople?: string[]; family?: "out" | "delivery" };
}
export interface Catalog { foods: Record<string, Food>; products: Product[]; recipes: Recipe[] }
