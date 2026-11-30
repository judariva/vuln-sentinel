import { register } from "@/i18n";
import es from "./today.es";

/** Registro de «today»: quien use sus claves importa este módulo (lo comprueba `test/i18n.test.ts`). */
register("today", es, () => import("./today.en"));
