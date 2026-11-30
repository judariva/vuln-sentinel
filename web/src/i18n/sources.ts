import { register } from "@/i18n";
import es from "./sources.es";

/** Registro de «sources»: quien use sus claves importa este módulo (lo comprueba `test/i18n.test.ts`). */
register("sources", es, () => import("./sources.en"));
