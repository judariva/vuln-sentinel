import { register } from "@/i18n";
import es from "./alerts.es";

/** Registro de «alerts»: quien use sus claves importa este módulo (lo comprueba `test/i18n.test.ts`). */
register("alerts", es, () => import("./alerts.en"));
