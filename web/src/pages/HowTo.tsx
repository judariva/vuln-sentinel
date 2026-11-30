import { useEffect, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { config } from "@/config";
import { PATHS } from "@/routes";

/**
 * Cómo funciona (VS-FRONT-IA-1, cambio 7): solo texto. Niveles y plazos, quién decide, qué no hace,
 * cómo leer el feed y cómo comprobar la firma. Los textos salen del mensaje base aprobado y de
 * `docs/copy/03-como-funciona.md` (VS-COPY-2). El nivel de cada tarjeta enlaza a `#niveles`.
 */

const LEVELS = [
  {
    lv: "A",
    name: "A · Explotada",
    rule: "Está en CISA KEV, o SSVC dice que se explota (exploitation = active), o un aviso oficial dice «explotada» y el verificador comprueba la cita.",
    when: "Hoy",
  },
  {
    lv: "B",
    name: "B · Exploit público",
    rule: "Hay un exploit o PoC público (Metasploit, Exploit-DB, autor de confianza o SSVC poc). Permite ejecutar código, saltarse la autenticación o leer y escribir ficheros; nunca solo DoS. Y el producto está en la lista de expuestos.",
    when: "Esta semana",
  },
  {
    lv: "C",
    name: "C · Toma de control sin exploit",
    rule: "Ejecución remota de código sin credenciales (AV:N/PR:N/UI:N) en un producto de la lista de expuestos, sin exploit público conocido.",
    when: "Planificar",
  },
] as const;

function Section({ id, eyebrow, title, children }: { id: string; eyebrow: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="vs-section scroll-mt-6" aria-labelledby={`h-${id}`}>
      <p className="vs-eyebrow">{eyebrow}</p>
      <h2 id={`h-${id}`} className="vs-h2">
        {title}
      </h2>
      <div className="mt-4 grid max-w-[72ch] gap-3.5">{children}</div>
    </section>
  );
}

function Table({ caption, head, rows }: { caption: string; head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={`${caption} (se desplaza a lo ancho)`}>
      <table className="w-full min-w-[520px] text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="py-2 pr-4 font-medium text-muted-foreground">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t align-top">
              {r.map((c, j) => (
                <td key={j} className="py-2 pr-4">
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const api = (path: string) => `${config.apiBaseUrl}${path}`;
const code = (s: string) => <code className="font-mono text-[0.9em]">{s}</code>;

export function HowToPage() {
  const { hash } = useLocation();
  // React Router no salta al ancla: lo hacemos al abrir la página y al cambiar el ancla.
  useEffect(() => {
    if (!hash) return;
    let id = hash.slice(1);
    try {
      id = decodeURIComponent(id);
    } catch {
      return;
    }
    document.getElementById(id)?.scrollIntoView();
  }, [hash]);
  const brand = config.brandName;
  return (
    <article aria-labelledby="como-titulo" className="pb-8" data-testid="howto">
      <header className="grid gap-3.5 pt-2">
        <p className="vs-eyebrow">Método</p>
        <h1 id="como-titulo" className="vs-h1">
          Cómo funciona
        </h1>
        <p className="vs-lead max-w-[72ch]">
          {brand} revisa cada CVE publicada. Señala las explotadas y las que tienen un exploit público en productos que suelen estar
          expuestos a Internet. Aquí tienes los criterios de alerta, quién decide el nivel y cómo comprobar cada publicación.
        </p>
        <nav aria-label="En esta página">
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {[
              ["#niveles", "Niveles y plazos"],
              ["#quien-decide", "Quién decide el nivel"],
              ["#que-no-hace", "Qué no hace"],
              ["#usar-el-feed", "Cómo leer el feed"],
              ["#firma", "Cómo comprobar la firma"],
            ].map(([to, label]) => (
              <li key={to}>
                <Link className="underline underline-offset-4" to={to}>
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </header>

      <Section id="niveles" eyebrow="Niveles" title="Niveles y plazos">
        <p>Las reglas fijan el nivel con la evidencia de explotación y el impacto. La nota CVSS no decide el nivel.</p>
        <Table
          caption="Niveles, criterio y plazo que proponemos"
          head={["Nivel", "Se cumple si…", "Plazo que proponemos"]}
          rows={[
            ...LEVELS.map((l) => [
              <span key="n" className="inline-flex items-center gap-2 font-semibold">
                <span className={`vs-lv-${l.lv.toLowerCase()} grid size-6 flex-none place-items-center rounded-[5px] font-mono text-xs`} aria-hidden="true">
                  {l.lv}
                </span>
                {l.name}
              </span>,
              l.rule,
              l.when,
            ]),
            ["Sin alerta", "Lo demás. Va al feed y al resumen diario, sin alerta.", "Ninguno"],
          ]}
        />
        <p>El nivel solo sube. Bajarlo exige una decisión manual, que queda registrada.</p>
        <h3 className="text-base font-semibold tracking-tight">Dos plazos distintos</h3>
        <Table
          caption="Plazo de la alerta y fecha límite de KEV"
          head={["Plazo", "Qué es", "Quién lo fija", "A quién obliga"]}
          rows={[
            [`Plazo de ${brand} (hoy, esta semana, planificar)`, "Recomendación según el nivel", brand, "A nadie. Es una recomendación para cualquier organización."],
            [
              <>Fecha límite de KEV ({code("dueDate")})</>,
              "Fecha en que hay que haber corregido una CVE del catálogo KEV",
              "CISA, por la directiva BOD 22-01",
              "Solo a las agencias federales civiles de EE. UU. Para el resto es una referencia.",
            ],
          ]}
        />
        <p>La ficha de cada alerta muestra los dos por separado.</p>
      </Section>

      <Section id="quien-decide" eyebrow="Reglas e IA" title="Quién decide el nivel">
        <Table
          caption="Qué hacen las reglas y la IA"
          head={["", "Qué hace", "Qué no puede hacer"]}
          rows={[
            [
              <b key="r">Las reglas</b>,
              "Deciden el nivel. Son fijas y públicas: con los mismos datos dan siempre el mismo resultado, y cualquiera puede leerlas y probarlas.",
              "Inventar datos: solo usan hechos de las fuentes.",
            ],
            [
              <b key="i">La IA</b>,
              "Escribe el resumen de la ficha y busca pruebas: un aviso oficial que diga «explotada», o si el código de un exploit publicado hace lo que dice. Cada afirmación lleva el enlace a su fuente, y un verificador sin IA comprueba que la cita existe.",
              "Bajar un nivel. Solo puede subirlo, y solo con una cita comprobada: aviso oficial de explotación lleva a A; exploit demostrado con líneas del código lleva de C a B.",
            ],
          ]}
        />
        <p>Si la IA falla, se mantiene el nivel que fijan las reglas. Solo una decisión manual registrada puede bajarlo.</p>
      </Section>

      <Section id="que-no-hace" eyebrow="Límites" title="Qué no hace">
        <ul className="grid list-disc gap-1.5 pl-5">
          <li>No conoce tus equipos: tu herramienta cruza el feed con tu inventario.</li>
          <li>No escanea ni prueba sistemas.</li>
          <li>No registra quién lo usa: sin cuentas ni lista de suscriptores.</li>
        </ul>
        <p>
          Si una fuente no responde, se marca «sin datos» y lo que depende de ella también. Nunca sale como «sin novedades».
        </p>
      </Section>

      <Section id="usar-el-feed" eyebrow="Feed y API" title="Cómo leer el feed">
        <p>Todo es gratis e igual para todos. Tu herramienta lo consulta cuando quiere: el monitor no sabe quién lo usa.</p>
        <Table
          caption="Documentos públicos de la API"
          head={["Documento", "Para qué"]}
          rows={[
            [
              <a key="l" className="underline underline-offset-4" href={api("/v1/feed/alerts/latest.json")}>
                {code("/v1/feed/alerts/latest.json")}
              </a>,
              "Las alertas A, B y C vigentes, con su nivel y la fecha del último cambio.",
            ],
            [code("/v1/feed/{alerts|all}/changes"), "Los cambios, del más reciente al más antiguo. El feed «all» lleva todas las CVE; «alerts», solo las que alertan."],
            [code("/v1/vulns/{id}.json"), "La ficha de una CVE en formato OSV: rangos afectados, versión corregida y evidencia."],
            [
              <a key="d" className="underline underline-offset-4" href={api("/v1/today/flow.json")}>
                {code("/v1/today/flow.json")}
              </a>,
              "El documento del día: cuántas CVE se revisaron, por qué no alertan y el estado de cada fuente.",
            ],
          ]}
        />
        <p>
          El formato es OSV 1.9. Las herramientas OSV leen los campos estándar (paquete y rangos de versiones). Los productos de fabricante y
          los datos propios van en {code("database_specific")}, que una herramienta genérica puede ignorar.
        </p>
      </Section>

      <Section id="firma" eyebrow="Firma" title="Cómo comprobar la firma">
        <p>Cada documento lleva una firma ES256. Con ella compruebas quién lo publicó y si ha cambiado.</p>
        <Table
          caption="Cómo va firmado cada documento"
          head={["", ""]}
          rows={[
            ["Formato", "JWS con contenido separado (RFC 7797) sobre los bytes exactos del documento"],
            ["Algoritmo", "ES256 (ECDSA P-256)"],
            ["Dónde está la firma", <>En la misma ruta, terminada en {code(".jws")}</>],
            [
              "Clave pública",
              <a key="k" className="underline underline-offset-4" href={api("/.well-known/vuln-sentinel/keys.json")}>
                {code("/.well-known/vuln-sentinel/keys.json")}
              </a>,
            ],
            ["Quién firma", "El job de publicación. La API sirve lo firmado y no tiene la clave."],
          ]}
        />
        <p>Una firma válida no basta. Fija la huella de la clave publicada fuera de este sitio, rechaza un documento demasiado antiguo y guarda el último que viste para detectar un retroceso.</p>
        <p>
          El script de ejemplo del repositorio ({code("examples/verify/verify.py")}) hace las tres cosas. También hay una versión solo con
          openssl en {code("examples/verify/")}.
        </p>
      </Section>

      <p className="mt-10 text-sm">
        <Link className="underline underline-offset-4" to={PATHS.today}>
          Ver lo de hoy
        </Link>
      </p>
    </article>
  );
}
