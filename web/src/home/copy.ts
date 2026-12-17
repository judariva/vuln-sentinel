import { register, tk, type Vars } from "@/i18n";
import es from "./copy.es";

/**
 * Registro de los textos propios de Inicio (`homeP2.*`): el español viaja con este módulo y el inglés
 * se carga aparte, como los demás espacios. P0 los puede pasar al catálogo común sin cambiar el texto.
 */
register("homeP2", es, () => import("./copy.en"));

type K = keyof typeof es;
type Plural = { [P in K]: P extends `${infer B}.one` ? B : never }[K];

export const h = (k: K, vars?: Vars): string => tk(k, vars);

/** Plural simple (`.one` si n = 1, `.other` si no): vale para es y en. */
export const hp = (base: Plural, n: number, vars?: Vars): string => tk(`${base}.${n === 1 ? "one" : "other"}`, { ...vars, n });
