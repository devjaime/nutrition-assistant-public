/**
 * Health conditions the engine understands. To add one, an entry in this table is enough.
 * `professional: true` = the app does not build its own plan: it asks for the goals set by the care team.
 * The source of every number is in docs/engine.md.
 */
import { T, type Text } from "./i18n.ts";

export interface ConditionRules {
  name: Text;
  professional?: boolean;
  withoutMenu?: Text;           // not even with external goals: the engine does not control something this condition requires
  avoidFoods?: string[];
  avoidAllergens?: string[];
  fiberPer1000Kcal?: number;
  saturatedMax?: number;      // fraction of energy
  sodiumIdealMg?: number;      // the menu moves towards this value without requiring it
  carbsMax?: number;  // fraction of energy
  evenCarbs?: boolean;
  advice?: Text;
}

const GLUCOSE: Omit<ConditionRules, "name"> = { fiberPer1000Kcal: 14, saturatedMax: 0.1, carbsMax: 0.45, evenCarbs: true, avoidFoods: ["pound_cake", "jelly"] };

export const CONDITIONS = {
  overweight: { name: T("overweight or obesity", "sobrepeso u obesidad"), fiberPer1000Kcal: 14 },
  prediabetes: { name: T("prediabetes", "prediabetes"), ...GLUCOSE, advice: T("If you are overweight, losing 5% to 7% of your weight helps prevent diabetes. Confirm it at your next check-up.", "Con sobrepeso, bajar entre 5 % y 7 % del peso ayuda a prevenir la diabetes. Confírmalo en tu próximo control.") },
  diabetes: { name: T("diabetes", "diabetes"), ...GLUCOSE, advice: T("This menu goes along with your treatment, it does not replace it. Do not change medication on your own, and show this menu to your care team.", "Este menú acompaña tu tratamiento, no lo reemplaza. No cambies remedios por tu cuenta y muéstraselo a tu equipo de salud.") },
  hypertension: { name: T("high blood pressure", "hipertensión"), sodiumIdealMg: 1500, saturatedMax: 0.1, advice: T("The menu lowers sodium and adds vegetables, fruit and legumes. Keep up your check-ups and medication.", "El menú baja el sodio y suma verduras, frutas y legumbres. Sigue con tus controles y remedios.") },
  high_cholesterol: { name: T("high cholesterol", "colesterol alto"), saturatedMax: 0.06, fiberPer1000Kcal: 14, advice: T("The menu limits saturated fat. Keep up your check-ups and medication.", "El menú limita las grasas saturadas. Sigue con tus controles y remedios.") },
  celiac: { name: T("celiac disease", "enfermedad celíaca"), avoidAllergens: ["gluten"], advice: T("Buy products labelled gluten-free, including those that naturally contain none, and cook with separate utensils and surfaces.", "Compra productos rotulados libres de gluten, también los que no lo llevan por naturaleza, y cocina con utensilios y superficies aparte.") },
  lactose_intolerance: { name: T("lactose intolerance", "intolerancia a la lactosa"), avoidAllergens: ["lactose"], advice: T("The menu uses only lactose-free dairy. Check that the package says so, also on breads, cakes and ready meals.", "El menú usa solo lácteos sin lactosa. Revisa que el envase lo diga, también en panes, queques y comidas preparadas.") },
  kidney_disease: { name: T("kidney disease", "enfermedad renal"), professional: true, withoutMenu: T("The engine does not control potassium or phosphorus yet, and that matters in kidney disease.", "El motor todavía no controla potasio ni fósforo, y en la enfermedad renal eso importa.") },
  pregnancy: { name: T("pregnancy", "embarazo"), professional: true, avoidFoods: ["prep_jumbo_111524"], advice: T("Avoid raw fish, raw eggs and unpasteurized dairy.", "Evita pescados y huevos crudos y lácteos sin pasteurizar.") },
  breastfeeding: { name: T("breastfeeding", "lactancia"), professional: true },
  eating_disorder: { name: T("eating disorder", "trastorno de la conducta alimentaria"), professional: true, withoutMenu: T("A menu with calories and portions can do harm here. This plan belongs to the care team.", "Un menú con calorías y porciones puede hacer daño aquí. Este plan le corresponde a su equipo tratante.") },
  other: { name: T("another condition", "otra condición"), professional: true },
} satisfies Record<string, ConditionRules>;

export type Condition = keyof typeof CONDITIONS;
export const rulesOf = (c: Condition): ConditionRules => CONDITIONS[c];

export const ALLERGEN_NAMES: Record<string, Text> = {
  gluten: T("gluten", "gluten"), milk: T("milk", "leche"), lactose: T("lactose", "lactosa"), egg: T("egg", "huevo"), peanut: T("peanut", "maní"),
  tree_nuts: T("tree nuts", "frutos secos"), soy: T("soy", "soya"), fish: T("fish", "pescado"), sesame: T("sesame", "sésamo"),
};
