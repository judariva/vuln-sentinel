import { labels } from "@/i18n";
import "@/i18n/shared";

/** Nombre de cada tipo de cambio del feed, en el idioma activo. Un tipo desconocido sale tal cual. */
export const CHANGE_LABEL: Record<string, string> = labels({
  new: "change.new",
  level_up: "change.level_up",
  kev_added: "change.kev_added",
  poc_added: "change.poc_added",
  fix_released: "change.fix_released",
  epss_jump: "change.epss_jump",
  range_completed: "change.range_completed",
  withdrawn: "change.withdrawn",
  updated: "change.updated",
});

export function changeLabel(type: string): string {
  return CHANGE_LABEL[type] ?? type;
}
