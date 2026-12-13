import { register } from "@/i18n";
import es from "./reference.es";

/** Registro de «reference»: quien use sus claves importa este módulo. */
register("reference", es, () => import("./reference.en"));
