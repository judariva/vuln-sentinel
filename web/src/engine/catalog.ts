/**
 * Catálogo de las estaciones de la escena de Hoy: cada una es un control de `architecture.yaml`.
 * Los textos se contrastaron con el código (ADR-0028, «Precisión») y `test/engine-catalog.test.ts`
 * comprueba que cada ID existe, que cada prueba citada existe en el repo y que las cifras del agente
 * están en el nombre de CTL-006.
 */

export type StationKey = "src" | "agent" | "sign" | "watch";
export const STATION_KEYS: StationKey[] = ["src", "agent", "sign", "watch"];

export interface StationInfo {
  /** Controles que agrupa la estación; el primero es el que da nombre a la píldora. */
  ctl: string[];
  title: string;
  line: string;
  threat: string;
  thr: string[];
  does: string;
  /** Rutas de pruebas en el repo (relativas a la raíz). */
  proof: string[];
  /** Propiedades fijas, sin estado de ejecución (ADR-0028, regla 4). */
  statics: [string, string][];
  /** Solo el agente: cómo se valida lo que dice la IA, en orden. */
  validation?: [string, string, string][];
}

export const AGENT_LIMITS = { steps: 12, tokens: "60.000", usdDay: "1,5" } as const;

export const STATIONS: Record<StationKey, StationInfo> = {
  src: {
    ctl: ["CTL-012"],
    title: "Entrada con fail-closed",
    line: "Fail-closed por fuente",
    threat: "Una fuente caída se lee como «sin novedades»",
    thr: ["THR-009"],
    does: "Cada fuente se lee con plazo. Un timeout, un HTTP no 2xx, un dato roto, una lectura incompleta o un dato más viejo que el umbral dan UNKNOWN y ningún registro. Al volver entra el atraso.",
    proof: ["tests/test_sources.py"],
    statics: [["CTL-007", "La primera lectura de cada fuente es la referencia: 0 alertas."]],
  },
  agent: {
    ctl: ["CTL-001", "CTL-002", "CTL-004", "CTL-006"],
    title: "Agente acotado",
    line: "max(reglas, IA) y citas",
    threat: "La IA baja un nivel o inventa una cita",
    thr: ["THR-002", "THR-003"],
    does: `Solo investiga candidatas B y C. Herramientas de solo lectura, dominios permitidos y solo GET. Cada afirmación lleva cita y un verificador determinista la comprueba. Topes: ${AGENT_LIMITS.steps} pasos, ${AGENT_LIMITS.tokens} tokens por candidato y ${AGENT_LIMITS.usdDay} USD al día. El nivel final es el mayor entre reglas e IA.`,
    proof: ["tests/test_agent.py", "tests/test_rules.py", "eval/cases"],
    statics: [["CTL-003", "El contenido externo entra como datos; el agente no tiene herramienta de publicar."]],
    validation: [
      ["Sandbox", "Solo dos herramientas: fetch_url (GET a dominios permitidos, sin redirecciones) y submit_dossier. Cualquier otra se deniega sin ejecutarse.", "CTL-003 · CTL-004"],
      ["Esquema", "El expediente tiene que validar su JSON Schema y ser de esa CVE. Si no, se rechaza entero.", "CTL-022"],
      ["Citas", "Cada afirmación lleva cita literal. El verificador la busca en la fuente leída: si no está, es corta, es de otra CVE o las líneas no son código, la afirmación se descarta.", "CTL-002"],
      ["Subida acotada", "Lo que la IA puede subir se recorta a lo que prueban las citas: A solo con aviso oficial de esa CVE; E5 solo de C a B con líneas de código de un repositorio no sospechoso.", "CTL-022 · CTL-028"],
      ["max(reglas, IA)", "El nivel final es el mayor de los dos. Si la IA propone bajar, se registra y no se aplica.", "CTL-001"],
      ["Topes", `${AGENT_LIMITS.steps} pasos, ${AGENT_LIMITS.tokens} tokens por candidata y ${AGENT_LIMITS.usdDay} USD al día. Al superarlos, revisión humana.`, "CTL-006"],
    ],
  },
  sign: {
    ctl: ["CTL-014"],
    title: "Firma del feed",
    line: "Feed firmado ES256",
    threat: "Alguien altera el feed entre el origen y tú",
    thr: ["THR-012"],
    does: "El job de publicación firma cada documento con JWS ES256 sobre los bytes exactos, con una clave que la API no tiene (ADR-0026). Se verifica con openssl o Python.",
    proof: ["tests/test_feed_sign.py", "tests/test_feed.py", "tests/test_api.py"],
    statics: [
      ["CTL-016", "La API pública solo admite GET."],
      ["CTL-030", "Huella de la clave publicada fuera del origen, para fijarla al verificar."],
    ],
  },
  watch: {
    ctl: ["CTL-023"],
    title: "Vigilante externo",
    line: "Vigilante externo",
    threat: "El feed se para y nadie se entera",
    thr: ["THR-020"],
    does: "Comprueba desde fuera la firma y la frescura del feed. Falla si el feed tiene 30 min o más, si una fuente lleva más de 2 h en UNKNOWN o si la clave cambió.",
    proof: ["tests/test_watchdog.py"],
    statics: [],
  },
};

/** Las únicas herramientas del agente (`src/vs/agent/investigator.py`). La escena no pinta otras. */
export const AGENT_TOOLS = ["fetch_url", "submit_dossier"] as const;

export const STATE_TEXT = { active: "Activo", blocked: "Bloqueó", degraded: "Desconocido", planned: "Previsto" } as const;
export const STATE_LONG = {
  active: "actuó hoy y hay dato",
  blocked: "paró algo hoy",
  degraded: "falló o falta el dato",
  planned: "declarado, no operando",
} as const;
