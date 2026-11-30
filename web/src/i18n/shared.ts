import { register } from "@/i18n";
import es from "./shared.es";

/** Registro de «shared»: quien use sus claves importa este módulo (lo comprueba `test/i18n.test.ts`). */
register("shared", es, () => import("./shared.en"));
