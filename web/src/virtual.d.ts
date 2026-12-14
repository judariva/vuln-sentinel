/** Módulo que genera `scripts/api-reference.mjs` a partir de `schema/` (VS-DOCREF-1). */
declare module "virtual:api-reference" {
  const reference: import("./lib/apiReference").Reference;
  export default reference;
}
