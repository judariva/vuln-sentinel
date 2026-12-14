# Claves de firma del feed

El feed se firma con ES256 (JWS detached, RFC 7797; ADR-0008). Las claves públicas se sirven en
`/.well-known/vuln-sentinel/keys.json`, **del mismo origen que el feed**. Quien controle el origen
podría cambiar a la vez los documentos, sus firmas y el JWKS, y la firma «verificaría».

Por eso la huella de cada clave se publica también **fuera del origen**:

- en este fichero, que solo cambia por PR revisado en el repositorio;
- en las notas de cada release.

El consumidor fija esas huellas (`--expected-thumbprint`) y no confía en una clave del JWKS que no
tenga ninguna de ellas. Cómo hacerlo: [`examples/verify/README.md`](../../examples/verify/README.md).

## Huella

Huella RFC 7638 (JWK Thumbprint): SHA-256 de los miembros obligatorios de la JWK, en orden
lexicográfico y sin espacios, en base64url sin relleno. Para una clave EC P-256:

```text
BASE64URL(SHA-256('{"crv":"P-256","kty":"EC","x":"<x>","y":"<y>"}'))
```

`x` e `y` van con su longitud completa (32 bytes). No dependen del `kid`, del `use` ni del `alg`.
Para calcularlas desde un JWKS: `python3 examples/verify/verify.py --list-thumbprints keys.json`.

## Claves del servicio

| `kid` | Huella RFC 7638 | Válida desde | Retirada | Estado |
|---|---|---|---|---|
| `0uhk8W3A5X3lIqBYKbN7ZnCk112KeW5J8bDysUtwTRY` | `0uhk8W3A5X3lIqBYKbN7ZnCk112KeW5J8bDysUtwTRY` | antes del 30-11-2026 | — | Vigente. `kid` con el que firma desde VS-BRAND-1 |
| `example-2026-01` (alias) | `0uhk8W3A5X3lIqBYKbN7ZnCk112KeW5J8bDysUtwTRY` | antes del 30-11-2026 | — | Vigente. Misma clave: `kid` de lo firmado antes de VS-BRAND-1 |

Las dos filas son **la misma clave** de Key Vault: tienen la misma huella. Quien fija huellas no
tiene que cambiar nada. La fecha exacta en que empezó a firmar no se ha podido comprobar desde el
repositorio; se sabe que firmaba el 30-11-2026.

Reglas:

- Una clave nueva entra en esta tabla **antes** de que el servicio firme con ella, para que los
  consumidores la añadan a sus huellas fijadas durante la rotación.
- Una clave retirada se queda en la tabla con su fecha de retirada. Su fila no se borra.
- Las notas de cada release llevan la tabla vigente.

## `kid` = huella (VS-BRAND-1)

Desde VS-BRAND-1, el `kid` de la firma es la **huella RFC 7638 de la clave**, calculada por el
servicio en tiempo de ejecución a partir de la clave pública de Key Vault. No se configura a mano:
si la clave rota, el `kid` cambia con ella. Si la configuración de la marca trae un `kid`
(`feed.key_id`), tiene que ser esa huella o el job que firma no arranca.

### Hecho operativo: el cambio de `kid` de la clave de producción

Hasta VS-BRAND-1, producción firmaba con la clave de la tabla pero con el `kid` de la marca de
ejemplo, `example-2026-01`. **La clave no cambió**; cambió solo su `kid`.

| | Antes | Después |
|---|---|---|
| `kid` de las firmas nuevas | `example-2026-01` | `0uhk8W3A5X3lIqBYKbN7ZnCk112KeW5J8bDysUtwTRY` |
| Clave y huella | `0uhk8W3A…` | la misma |
| Lo ya firmado (horas selladas, registros, resúmenes) | — | conserva sus bytes, su `.jws` y su `kid` |
| `keys.json` | una entrada, `example-2026-01` | la clave activa primero y la misma clave con `kid` `example-2026-01` |

Qué tiene que hacer el consumidor:

- Si fija **huellas** (lo recomendado): nada. Las dos entradas del JWKS tienen la misma huella.
- Si fija un **JWKS** entero o busca la clave por `kid` en una copia guardada: añadir la entrada
  nueva o volver a descargar `keys.json`. Con una copia antigua, las firmas nuevas fallan con
  «kid no está en el JWKS».
- Si guarda el `kid` del último documento: verá el cambio en la primera hora firmada después del
  despliegue. No indica una clave nueva.

El alias `example-2026-01` se mantiene mientras quede algo servido con ese `kid`. Las horas selladas
caducan con la retención (30 días), pero un registro no se vuelve a firmar si sus bytes no cambian,
así que el alias no se retira hasta que ninguna firma guardada lo use. Retirarlo es una decisión que
entra en esta tabla.

## Rotación: qué claves lleva `keys.json` (VS-KEYROT-1)

Lo firmado no se vuelve a firmar si sus bytes no cambian: un registro conserva su `.jws` y su
`kid` aunque la clave rote. Por eso el JWKS no puede llevar solo la clave activa.

`keys.json` lo compone una sola función (`FeedPublisher.keys`). El job de publicación lo guarda en
`feed_signature` y lo escribe en el estático, y la API sirve esos mismos bytes. Solo si la API
tiene claves anteriores configuradas (`previous_signers`) o no hay JWKS guardado, lo compone ella,
con la misma función y el historial de las firmas que carga. Lleva, en este orden:

| Orden | Clave | De dónde sale |
|---|---|---|
| 1 | La activa | El firmante (Key Vault en producción) |
| 2 | La activa con cada `kid` anterior de la misma clave | `feed.legacy_key_ids` de la marca |
| 3 | Claves anteriores configuradas a mano | `previous_signers` de la API (hoy, solo pruebas y desarrollo) |
| 4 | Cada clave del JWKS guardado cuyo `kid` aún firma algo guardado | `feed_signature`: firmas no caducadas |

**Cuánto sigue una clave anterior en el JWKS**: mientras haya en `feed_signature` una firma vigente
con su `kid`. Las horas selladas y los resúmenes caducan con la retención (30 días). Los registros
no caducan, así que una clave con la que se firmó algún registro sigue en el JWKS hasta que ese
registro cambie y se vuelva a firmar. Cuando ninguna firma guardada la usa, la siguiente ejecución
de publish la quita del JWKS. Su fila de esta tabla se queda, con la fecha de retirada.

Antes de rotar:

- La clave nueva entra en la tabla de arriba (regla de siempre).
- Quita `feed.legacy_key_ids` y `feed.key_id` de la marca. Un alias de la clave nueva con el `kid`
  de la anterior haría que lo firmado antes no verificase. Si queda, publish **para** con un error
  que nombra el `kid` (fail-closed) y no publica un JWKS que rompa firmas.
- Si una firma guardada usa un `kid` que no está ni en el JWKS guardado ni en la configuración,
  publish lo registra (`keys_missing`): esas firmas no verifican y no hay de dónde sacar la clave.

## Clave de ejemplo

`examples/verify/jwks.example.json` tiene una clave de ejemplo que **no es del servicio** y cuya
parte privada no existe. Sirve para comprobar que calculas la huella igual:

| `kid` | Huella RFC 7638 |
|---|---|
| `example-2026-01` | `hOJM_ycvGa6-izFAn7oa4T5VROaIblHeNkamYcg3H4g` |
