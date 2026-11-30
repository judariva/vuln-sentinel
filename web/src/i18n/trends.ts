import { register } from "@/i18n";
import es from "./trends.es";

/** Registro de «trends»: quien use sus claves importa este módulo (lo comprueba `test/i18n.test.ts`). */
register("trends", es, () => import("./trends.en"));
