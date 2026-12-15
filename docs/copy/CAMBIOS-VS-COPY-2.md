# Cambios de redacción · VS-COPY-2

Se han revisado el mensaje base, la portada, los dos README, la explicación del funcionamiento y los catálogos de pantallas en español e inglés. Los textos abren con el hecho o la acción y dejan el detalle técnico para después. El inglés está redactado para su contexto, sin calcar el orden del español.

## Diez frases, antes y después

| Archivo | Antes | Después |
|---|---|---|
| `00-mensaje-base.md` | «Todo lo que dice vuln-sentinel se puede verificar. Lo que hoy es una prueba puntual pasa a ser un dato vivo de la web.» | «Puedes comprobar la firma, el nivel y la evidencia de cada ficha. Las mediciones puntuales pasarán a la web cuando existan las series necesarias.» |
| `00-mensaje-base.md` | «En la práctica: si la IA falla o no está disponible, el nivel no cambia. Lo calculan las reglas. Un nivel solo baja por una decisión manual, que queda registrada.» | «Si la IA falla, se mantiene el nivel que fijan las reglas. Solo una decisión manual registrada puede bajarlo.» |
| `01-portada.md` | «¿Qué vulnerabilidades hay que parchear primero?» | «Qué vulnerabilidades revisar primero» |
| `01-portada.md` | «Recogemos, clasificamos, explicamos y firmamos» | «De las fuentes al feed firmado» |
| `03-como-funciona.md` | «Respuesta corta: lo nuevo y lo que cambia. No se alerta del histórico.» | «Alertan las CVE nuevas y las antiguas con un hecho nuevo. La carga inicial sirve de referencia.» |
| `04-catalogo-pantallas.md` | «Dónde cae el trabajo» | «Alertas por tipo de equipo» |
| `en/00-core-message.md` | «In practice: if the AI fails or is unavailable, the level stays as the rules set it. A level only goes down by a manual, logged decision.» | «If the AI fails, the level set by the rules stays in place. Only a logged manual decision can lower it.» |
| `en/01-home.md` | «Which vulnerabilities should you patch first?» | «Which vulnerabilities need review first» |
| `en/01-home.md` | «We collect, classify, explain and sign» | «From public sources to a signed feed» |
| `en/04-screens.en.md` | «Where the work lands» | «Alerts by device type» |

## Giros retirados

Recuento de apariciones en los nueve borradores modificados, antes de editar. Cada fila cuenta la expresión exacta, sin distinguir mayúsculas. No se cuenta el glosario ni la columna histórica «Antes» como texto nuevo de interfaz.

| Expresión | Apariciones retiradas |
|---|---:|
| `real-world exploitation` | 2 |
| `Respuesta corta:` | 5 |
| `In practice:` | 1 |
| `Recogemos, clasificamos, explicamos y firmamos` | 1 |
| `We collect, classify, explain and sign` | 1 |
| `¿Qué vulnerabilidades hay que parchear primero?` | 1 |
| `Which vulnerabilities should you patch first?` | 1 |
| `Todo lo que dice vuln-sentinel se puede verificar.` | 1 |
| `Dónde cae el trabajo` | 2 |
| `Where the work lands` | 2 |

Las expresiones comerciales prohibidas no aparecían en el texto propuesto. «Solución» sigue en dos celdas de la columna histórica «Antes» del catálogo español; se conserva para que se pueda comparar con el texto anterior.

## Lo que no se ha tocado

- `glosario.md`: fija los términos en los dos idiomas y los valores de la API.
- Niveles A/B/C, claves de interfaz, campos, rutas, comandos y nombres de estándares: describen el contrato técnico. También se han mantenido las etiquetas «simulado» y «ejemplo».
- Cifras, fechas, fuentes y marcadores de datos vivos: no se han recalculado. Las cifras de la validación del 29-11-2026 (88 CVE, 0 discrepancias; 165/165 firmas) llevan `[FUENTE?]` en español e inglés porque el propio borrador indica que el informe aún no está publicado.
- La columna «Antes» de `04-catalogo-pantallas.md`: documenta los textos anteriores y permite revisar el cambio.

## Dudas para Juan

1. ¿Dónde se publicará el informe de validación del 29-11-2026? Al enlazarlo se podrán retirar los marcadores `[FUENTE?]` de las cifras 88/0 y 165/165.
2. Para `[V3]`, ¿quieres contar las CVE publicadas en la ventana que figuran en KEV o las alertas A del periodo? El mensaje base advierte que son series distintas.
3. Si cambia `config/exposed-products.yaml`, ¿se volverá a medir la cifra de 683 antes de publicarla en la portada?
4. ¿Cuándo tendrá el feed una medida temporal con fuente para `live.fix.mitigation`? El catálogo ya indica que la frase no debe mostrarse mientras no exista el campo.
