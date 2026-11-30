import { register } from "@/i18n";
import es from "./howto.es";

/** Registro de «howto»: quien use sus claves importa este módulo (lo comprueba `test/i18n.test.ts`). */
register("howto", es, () => import("./howto.en"));
