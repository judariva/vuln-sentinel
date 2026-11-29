import { useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "@/lib/capabilities";

/**
 * Entrada de un bloque al llegar a él (la clase `.in` de la demo, aquí `.vs-in`): las barras se
 * rellenan, las líneas se dibujan y los contadores suben. Con movimiento reducido o sin
 * `IntersectionObserver` (jsdom), el bloque sale ya en su estado final. Como en la demo, a los 8 s
 * entra aunque no se haya visto (para capturas y lectores que no desplazan).
 */
export function useReveal<T extends Element>(threshold = 0.25) {
  const ref = useRef<T | null>(null);
  const [shown, setShown] = useState(() => typeof IntersectionObserver === "undefined" || prefersReducedMotion());
  useEffect(() => {
    const el = ref.current;
    if (shown || !el) return;
    const io = new IntersectionObserver(
      (es) => {
        if (es.some((e) => e.isIntersecting)) setShown(true);
      },
      { threshold },
    );
    io.observe(el);
    const late = setTimeout(() => setShown(true), 8000);
    return () => {
      io.disconnect();
      clearTimeout(late);
    };
  }, [shown, threshold]);
  return { ref, shown };
}
