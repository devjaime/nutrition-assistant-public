/** When the prices of each store were last consulted. */
import { useEffect, useState } from "preact/hooks";
import type { StoreStatus } from "../backend/prices.ts";
import { day, read, state, STORE_NAMES, t } from "./state.ts";
import { Icon } from "./ui.tsx";

const locale = () => (state.lang === "en" ? "en-US" : "es-CL"), santiago = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale(), { timeZone: "America/Santiago", ...o }).format(new Date(iso));
export function checkedAt(iso: string): string {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date(iso)), days = Math.round((Date.parse(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date())) - Date.parse(date)) / 864e5), time = santiago(iso, { hour: "numeric", minute: "2-digit" });
  return days <= 0 ? t(`today at ${time}`, `hoy a las ${time}`) : days === 1 ? t(`yesterday at ${time}`, `ayer a las ${time}`) : day(date, { day: "numeric", month: "long" });
}
export const statusText = (s: StoreStatus) => {
  const last = s.lastCheckedAt && checkedAt(s.lastCheckedAt);
  if (s.status === "running") return t("Checking now", "Consultando ahora") + (last ? t(`. Before, ${last}`, `. Antes, ${last}`) : "");
  if (!last) return t("Not checked yet", "Todavía no se consulta");
  if (s.status === "blocked") return t(`Last on ${last}. The store did not allow today's check`, `Última vez, ${last}. El local no permitió la consulta de hoy`);
  return last[0].toUpperCase() + last.slice(1);
};
export function PricesChecked({ stores }: { stores: string[] }) {
  const [data, setData] = useState<{ stores: StoreStatus[] } | null>(null);
  useEffect(() => { let on = true; read<{ stores: StoreStatus[] }>("/prices").then((r) => { if (on) setData(r); }).catch(() => { /* the list works without it */ }); return () => { on = false; }; }, []);
  const mine = data?.stores.filter((s) => stores.includes(s.store) && s.products > 0) ?? [];
  if (!mine.length && !stores.includes("lider")) return null;
  return <section class="checked"><h3><Icon name="clock" size={20} />{t("Prices last checked", "Última consulta de precios")}</h3><dl>{mine.map((s) => <div><dt>{STORE_NAMES[s.store]}</dt><dd>{statusText(s)}</dd></div>)}{stores.includes("lider") && <div><dt>Lider</dt><dd>{t("From your receipts", "Con tus boletas")}</dd></div>}</dl></section>;
}
