/** Forma de `virtual:api-reference`, que genera `scripts/api-reference.mjs` en el build. */

/** Texto del OpenAPI o del catálogo. `en: null` = falta la traducción o está caducada. */
export interface Text {
  es: string;
  en: string | null;
}

export interface Field {
  path: string;
  type: string;
  required: boolean;
  desc: Text | null;
}

export interface Document {
  key: string;
  file: string;
  version: string | null;
  fields: Field[];
}

export interface Param {
  name: string;
  in: "path" | "query" | "header";
  required: boolean;
  type: string;
  desc: Text | null;
}

export interface Header {
  name: string;
  value: string | null;
  desc: Text | null;
  required: boolean;
}

export interface Response {
  code: string;
  desc: Text | null;
  contentType: string | null;
  headers: Header[];
  document: string | null;
  olderSchema: string | null;
}

export interface Example {
  request: string;
  contentType: string;
  body: unknown;
  truncated: boolean;
}

export interface Route {
  id: string;
  method: string;
  path: string;
  tag: string;
  summary: Text | null;
  description: Text | null;
  params: Param[];
  responses: Response[];
  example: Example | null;
}

export interface Reference {
  version: string;
  /** ¿El `kid` de las claves del ejemplo es la huella RFC 7638, como en producción? */
  exampleKidIsThumbprint: boolean | null;
  license: string;
  info: Text;
  tags: { name: string; desc: Text | null }[];
  routes: Route[];
  documents: Document[];
}
