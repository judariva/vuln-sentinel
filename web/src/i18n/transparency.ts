import { register } from "@/i18n";
import es from "./transparency.es";

/** Registro de «transparency»: quien use sus claves importa este módulo (lo comprueba `test/i18n.test.ts`). */
register("transparency", es, () => import("./transparency.en"));
