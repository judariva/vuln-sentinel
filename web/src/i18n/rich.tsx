import { Fragment, type ReactNode } from "react";
import { fill, raw, type Args, type Key, type Vars } from "@/i18n";

/**
 * Texto con marcas: `Pulsa <b>aquí</b> o <link>abre la ficha</link>. Nivel <lv/>.` → nodos de React.
 * Cada marca se pinta con su función; lo de dentro va siempre como texto, nunca como HTML. Sin anidar.
 * Así la frase entera va en una clave y el inglés puede cambiar el orden (regla del catálogo).
 *
 * Las marcas se separan ANTES de rellenar las variables: un dato de un tercero con `<b>` dentro
 * sale tal cual, como texto.
 */
export type RichMap = Record<string, (children: string) => ReactNode>;

const TAG = /<(\w+)\/>|<(\w+)>([\s\S]*?)<\/\2>/g;

const DEFAULTS: RichMap = {
  b: (c) => <b>{c}</b>,
  strong: (c) => <strong>{c}</strong>,
  em: (c) => <em>{c}</em>,
  code: (c) => <code className="font-mono">{c}</code>,
  br: () => <br />,
};

export function rich(template: string, map: RichMap = {}, vars?: Vars): ReactNode {
  const out: ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const m of template.matchAll(TAG)) {
    const at = m.index ?? 0;
    if (at > last) out.push(fill(template.slice(last, at), vars));
    const name = m[1] ?? m[2];
    const render = map[name] ?? DEFAULTS[name];
    if (!render) throw new Error(`rich: marca sin pintar <${name}>`);
    out.push(<Fragment key={i++}>{render(fill(m[3] ?? "", vars))}</Fragment>);
    last = at + m[0].length;
  }
  if (last < template.length) out.push(fill(template.slice(last), vars));
  return out.length === 1 ? out[0] : <>{out}</>;
}

/** `t` con marcas: la clave, cómo pintar cada marca y sus variables. */
export function rt<K extends Key>(key: K, map: RichMap, ...args: Args<K>): ReactNode {
  return rich(raw(key), map, args[0] as Vars | undefined);
}
