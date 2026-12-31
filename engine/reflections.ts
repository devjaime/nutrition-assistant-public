/** Short moments to stop and think. One question and one phrase per day, always the same for the same date. */
import { T, type Text } from "./i18n.ts";

export const QUESTIONS: { id: string; text: Text }[] = [
  { id: "hunger", text: T("Before your last meal, how hungry were you really?", "Antes de tu última comida, ¿cuánta hambre tenías de verdad?") },
  { id: "enjoyed", text: T("What did you enjoy eating today?", "¿Qué disfrutaste comer hoy?") },
  { id: "company", text: T("Who did you share a meal with?", "¿Con quién compartiste una comida?") },
  { id: "easy", text: T("What was easier today than last week?", "¿Qué te costó menos hoy que la semana pasada?") },
  { id: "hard", text: T("What moment of the day was the hardest?", "¿Qué momento del día fue el más difícil?") },
  { id: "energy", text: T("When did you have the most energy today?", "¿A qué hora tuviste más energía hoy?") },
  { id: "table", text: T("Did you eat sitting down, without your phone?", "¿Comiste en la mesa y sin el teléfono?") },
  { id: "thanks", text: T("Who would you thank for the food today?", "¿A quién le agradecerías la comida de hoy?") },
  { id: "new", text: T("Which new taste would you like to try?", "¿Qué sabor nuevo te gustaría probar?") },
  { id: "body", text: T("What did your body let you do today?", "¿Qué te permitió hacer tu cuerpo hoy?") },
  { id: "why", text: T("What are you doing this for?", "¿Para qué estás haciendo esto?") },
  { id: "kind", text: T("What would you tell a friend who had the day you had?", "¿Qué le dirías a un amigo que tuvo el día que tuviste?") },
  { id: "tomorrow", text: T("What small thing can you leave ready for tomorrow?", "¿Qué cosa chica puedes dejar lista para mañana?") },
  { id: "full", text: T("Did you stop when you had eaten enough?", "¿Paraste cuando ya habías comido suficiente?") },
];
export const PHRASES: Text[] = [
  T("A plate at a time.", "Un plato a la vez."),
  T("Eating well is a way of looking after your people.", "Comer bien también es cuidar a los tuyos."),
  T("One different meal does not undo a good month.", "Una comida distinta no deshace un buen mes."),
  T("Slow also gets there.", "Lento también se llega."),
  T("Today does not have to be perfect to count.", "Hoy no tiene que ser perfecto para contar."),
  T("Soup is ready when it is ready. So are you.", "La cazuela está cuando está. Tú también."),
  T("Hunger is information, not a fault.", "El hambre es información, no una falla."),
  T("Cooking for yourself is good company.", "Cocinarte también es hacerte compañía."),
  T("What you repeat matters more than what you promise.", "Lo que repites importa más que lo que prometes."),
];
const nth = (date: string) => Math.floor(Date.parse(date) / 864e5);
export const questionFor = (date: string) => QUESTIONS[nth(date) % QUESTIONS.length];
export const phraseFor = (date: string) => PHRASES[nth(date) % PHRASES.length];
