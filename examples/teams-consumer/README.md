# Consumidor de ejemplo para Teams

Lee el índice de cambios del feed de alertas de vuln-sentinel, comprueba su firma **antes de usar
nada** y manda una Adaptive Card 1.2 por cada alerta nueva a un webhook de Teams Workflows. Lo que
ya mandó no se repite.

Es el consumidor de ejemplo de [PLAN §12](../../PLAN.md) (P-8). **No forma parte del proyecto**:
aquí no se configura ningún consumidor real ni se guarda ninguna URL de webhook de terceros. El
primer consumidor de verdad vive en el entorno de quien consume y lee el feed público (diferido,
P-16) como cualquier otro.

- [`consumer.py`](consumer.py): el consumidor.
- [`receiver/receiver.py`](receiver/receiver.py): receptor de webhook local. Doble de pruebas: no
  habla con Teams. Valida la tarjeta, el tope de 28 KB y puede responder 429 para provocar el
  reintento.

## Qué hace

1. **Lee una página firmada.** Pide el `.jws` y el documento del índice de cambios de alertas
   (`/v1/feed/alerts/changes?since=…` o una hora sellada
   `/v1/feed/alerts/changes/{AAAA-MM-DDTHH}.json`), y verifica la firma JWS detached ES256
   ([ADR-0008](../../docs/architecture/adr/0008-firma-es256-en-key-vault.md),
   [`examples/verify/`](../verify/README.md)) sobre los **bytes exactos** del documento. La
   verificación es la de `examples/verify/verify.py`, cargada desde ahí para no duplicarla.
2. **Rechaza lo que no esté firmado.** La cabeza del índice que sirve la API en Azure va **sin
   firma** ([ADR-0026](../../docs/architecture/adr/0026-quien-firma-lo-que-sirve-la-api.md)): solo
   lo que publica `job-publish` está firmado (horas selladas, `latest.json`, registros). Si el
   `.jws` de la URL no es una firma, el consumidor **no usa esos datos**: avisa y sale con 3. La
   firma va primero que el documento, así que una firma mala significa cero peticiones al webhook.
3. **Filtra por inventario (opcional).** Con `--inventory FICHERO`, un JSON con la lista de
   identificadores que interesan: `["CVE-2099-1002", …]` o `{"ids": […]}`. Cada id vale tal cual o
   con su prefijo `VS-` (`CVE-2099-1002` casa con `VS-CVE-2099-1002`). Sin fichero, se envía todo
   lo que traiga la página.
4. **Deduplica por `(id, modified)`.** El fichero de `--state` guarda cada pareja ya enviada, con
   escritura atómica (temporal + `rename`). Un cambio nuevo en la misma alerta (`modified`
   distinto) sí se envía. Como una hora sellada se puede releer, no se descartan las parejas
   antiguas: el fichero crece con el número de entregas distintas.
5. **Envía una Adaptive Card 1.2** por alerta, con `type: message` y un único adjunto
   `application/vnd.microsoft.card.adaptive` de versión 1.2: nivel, id, cambios (`types`) y fecha
   UTC en un TextBlock. El cuerpo lleva el tope de **28 KB** de Teams; si lo pasara, esa alerta no
   se manda y no se anota. La tarjeta de ejemplo ocupa ~360 bytes.
6. **Reintenta con límites.** Por alerta: `--attempts` (3), espera `--backoff` (1 s) doblando en
   cada intento y `--timeout` (5 s) por petición. En un 429 se respeta `Retry-After`; si pide más
   de `--max-retry-after` (30 s), se deja para la siguiente ejecución en vez de dormir. No se
   siguen redirecciones en ningún caso.

Salidas: `0` si lo pendiente se envió (o no había nada), `1` si alguna alerta no salió o falla la
lectura, la clave, el estado o falta `TEAMS_WEBHOOK_URL`, `2` si el uso no es válido y `3` si la
firma no vale o la página no es la que se espera (no se envía nada).

## Cómo se prueba en local

Usa el entorno del proyecto (Python 3.15 con `cryptography`). **Para probar desde cero**, ve
directamente al paso 6: pytest crea las claves, firma las páginas y arranca tanto el servidor
del feed como el receptor local. No hace falta una cuenta de Teams ni preparar archivos.

### 1. Material de prueba y receptor

```sh
cd examples/teams-consumer
# El receptor queda escuchando en 127.0.0.1:8765; el 429 consume un turno y luego todo es 200.
python3 receiver/receiver.py --port 8765 --statuses 429,200 --retry-after 1
```

Para la prueba manual necesitas una página firmada, su clave pública y un servidor local.
Sirve los archivos indicados en la tabla. En la consola del consumidor, sitúate también en
`examples/teams-consumer` y usa un `keys.json` local con la clave pública de la muestra:

| Qué | Archivo |
|---|---|
| La página firmada | `changes.json` y `changes.json.jws`, servidos en `http://127.0.0.1:8799/` |
| El JWKS con la clave que firmó | `keys.json` |
| Su huella RFC 7638 | `python3 ../verify/verify.py --list-thumbprints keys.json` |

Guarda en la variable `HUELLA` la huella que muestra la orden de la tabla. Se toma **del
fichero local**, no de la respuesta del servidor.

### 2. Primera ejecución: 429 y luego envío

```sh
TEAMS_WEBHOOK_URL=http://127.0.0.1:8765/webhook \
TEAMS_CONSUMER_KEY_THUMBPRINT="$HUELLA" \
python3 consumer.py \
  --feed http://127.0.0.1:8799/changes.json \
  --jws  http://127.0.0.1:8799/changes.json.jws \
  --keys keys.json --state estado.json
```

`TEAMS_WEBHOOK_URL` va **solo** en el entorno: no es una opción de línea de órdenes y la URL no
aparece nunca en los registros ni en el fichero de estado.

Esperado (exit `0`):

```text
firma válida (kid=prueba-0001)
2 entradas en la página; 2 del inventario; 2 sin enviar
enviada VS-CVE-2099-1001 (A, level_up)
enviada VS-CVE-2099-1002 (C, new)
```

El receptor muestra `429` para el primer POST, el consumidor espera el `Retry-After` de 1 s y el
segundo POST es `200`. Cada alerta queda en `estado.json` como `id@modified`:

```json
{"format": 1, "last_since": "2099-03-01T16",
 "sent": {"VS-CVE-2099-1001@2099-03-01T16:05:00Z": {"sent_at": "…", "modified": "2099-03-01T16:05:00Z"},
          "VS-CVE-2099-1002@2099-03-01T16:07:00Z": {"sent_at": "…", "modified": "2099-03-01T16:07:00Z"}}}
```

En este ejemplo de hora sellada, `last_since` guarda el campo firmado `hour`; no se añade
`?since=` a la URL de esa hora. En una cabeza firmada se usa `next`, no `generated_at`:
si hay un cursor, la siguiente consulta al índice abierto lo usa como `since`.

### 3. Segunda ejecución: nada repetido

La misma orden otra vez. Esperado: `2 entradas en la página; 2 del inventario; 0 sin enviar`,
exit `0` y ningún POST nuevo en el receptor.

### 4. Filtro por inventario

```sh
echo '["CVE-2099-1002"]' > inventario.json
# misma orden + --inventory inventario.json --state estado-inv.json
```

Esperado: `2 entradas en la página; 1 del inventario; 1 sin enviar` y un solo envío
(`VS-CVE-2099-1002`). También vale `{"ids": ["VS-CVE-2099-1002"]}`.

### 5. Lo que tiene que fallar

| Caso | Cómo | Esperado |
|---|---|---|
| Firma que no cuadra | servir otros bytes con el `.jws` de antes | `FIRMA NO VÁLIDA`, exit `3`, **0 POST**, sin fichero de estado |
| Clave no fijada | `TEAMS_CONSUMER_KEY_THUMBPRINT=huellafalsa` | `FIRMA NO VÁLIDA: la clave del kid … no tiene ninguna huella esperada`, exit `3`, 0 POST |
| Webhook que no acepta | `receiver.py --statuses 500`, `--backoff 0.2` para no esperar | `no enviada … respuesta 500, tras 3 intentos`, exit `1`, **nada anotado** |
| Sin webhook | quitar `TEAMS_WEBHOOK_URL` | `error: falta la variable de entorno TEAMS_WEBHOOK_URL`, exit `1` |
| Uso incorrecto | p. ej. `--attempts 0` | `error: --attempts tiene que ser 1 o más`, exit `1`; sin opciones obligatorias, `2` |

Un envío fallido no se marca como enviado: la siguiente ejecución lo reintenta. Si alguna falla,
tampoco se guarda el cursor, para que esa misma página se vuelva a pedir.

### 6. Pruebas automatizadas

Desde `examples/teams-consumer`, vuelve a la raíz con `cd ../..`. Si partes de la raíz, ejecuta
directamente esta orden con el entorno del proyecto:

```sh
uv run pytest -q tests/test_teams_consumer.py
```

## Qué no hace

- **No configura ningún consumidor real.** No hay webhook de Teams, ni suscripción, ni flujo de
  Workflows en el repositorio. La URL llega por entorno y se usa tal cual; HTTPS obligatorio, salvo
  `http://127.0.0.1` para el receptor local.
- **No confía en un JWKS sin comprobar.** Con `--trusted-thumbprint` (o
  `TEAMS_CONSUMER_KEY_THUMBPRINT`, separadas por comas) la clave del `kid` tiene que tener una de
  esas huellas; las huellas se toman de [`docs/feed/keys.md`](../../docs/feed/keys.md) o de las
  notas de release, nunca del JWKS descargado. **Sin huella fijada avisa y acepta la clave tal
  cual**: quien controle el origen podría cambiarla, así que sin huella la prueba vale para probar,
  no para producción.
- **No valida frescura ni retroceso del feed.** No mira `--max-age` ni que el índice no vaya hacia
  atrás; el estado solo sirve para no repetir envíos, no para detectar congelación. Para eso,
  [`examples/verify/README.md`](../verify/README.md) (`--max-age`, `--state`).
- **No usa la cabeza sin firma.** Si el `.jws` no es un JWS (el caso de la cabeza en Azure,
  ADR-0026) para: no lee datos sin verificar aunque el JSON esté ahí. Lo verificable son las horas
  selladas y lo que haya firmado publish.
- **No verifica la cadena `sha256` → registro.** Cada entrada trae el `sha256` de su registro, pero
  el consumidor no descarga ni comprueba cada registro: la firma cubre la página.
- **No reintenta entre ejecuciones ni programa nada.** Es un proceso de una pasada: lo que falla
  queda para cuando lo vuelva a lanzar quien lo tenga configurado (un cron, un temporizador).
- **No envía nada que no quepa.** Si una tarjeta pasara de 28 KB, esa alerta se descarta con aviso
  en vez de partirse en varias.
- **No habla con Teams.** El receptor valida la estructura y el tope de tamaño, no lo que Teams
  aceptaría de verdad (permisos, límites de frecuencia del canal, formato de Workflows).
