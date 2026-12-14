import { lazy, type ComponentType } from "react";
import { ready } from "@/i18n";

/**
 * `lazy()` para un bloque que registra espacios de textos (`import "@/i18n/x"`). El módulo registra
 * sus textos al evaluarse y el inglés llega aparte con `import()`: sin esperar, el componente se
 * pinta antes de tenerlo (en los tests, `t()` lanza; en el portal, sale en español). Aquí se espera
 * a `ready()` antes de entregar el componente. Un `lazy()` directo con textos propios lo rechaza
 * `test/lazy-ns.test.tsx`.
 */
export function lazyNs<M, P = object>(load: () => Promise<M>, pick: (m: M) => ComponentType<P>) {
  return lazy<ComponentType<P>>(() =>
    load().then(async (m) => {
      await ready();
      return { default: pick(m) };
    }),
  );
}
