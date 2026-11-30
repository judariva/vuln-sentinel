import { register } from "@/i18n";
import es from "./live.es";

/** Registro de «live»: quien use sus claves importa este módulo (lo comprueba `test/i18n.test.ts`). */
register("live", es, () => import("./live.en"));
