import { useSyncExternalStore } from "react";
import { getLang, subscribe, type Lang } from "@/i18n";

/** Idioma activo; el componente se vuelve a pintar cuando cambia o llega un espacio de nombres. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribe, getLang, getLang);
}
