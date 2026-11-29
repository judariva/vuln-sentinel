import { useEffect, useState } from "react";
import type { FlowDeviceType } from "@/engine/contract";
import { useScenes } from "@/home/useScenes";
import { cn } from "@/lib/utils";

/**
 * Miniatura del equipo (la de la demo aprobada). three llega aparte (`import()` dinámico): este
 * componente no lo mete en el JS inicial. Es decorativa (`alt=""`): el tipo de equipo va en el texto
 * de al lado. Se repinta al cambiar el tema.
 */
export function DeviceThumb({
  type,
  level,
  className,
  dim,
}: {
  type: FlowDeviceType;
  level: "A" | "B" | "C" | "U";
  className?: string;
  /** Más tenue: un tipo sin alertas hoy. */
  dim?: boolean;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [theme, setTheme] = useState(0);

  useEffect(() => {
    if (typeof MutationObserver === "undefined") return;
    const mo = new MutationObserver(() => setTheme((n) => n + 1));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);

  const allowed = useScenes();
  useEffect(() => {
    if (!allowed) return;
    let alive = true;
    import("@/three/thumbs")
      .then(({ thumb }) => {
        const url = thumb(type, level);
        if (alive) setSrc(url);
      })
      .catch((err: unknown) => console.error("No llegaron las miniaturas", err));
    return () => {
      alive = false;
    };
  }, [type, level, theme, allowed]);

  return (
    <span data-thumb={type} className={cn("block overflow-hidden", className)} style={{ opacity: dim ? 0.4 : 1 }}>
      {src ? <img alt="" src={src} className="size-full object-contain" /> : null}
    </span>
  );
}
