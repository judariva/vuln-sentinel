---
adr: "0035"
titulo: Laboratorio de reproducción en microVM efímera; más adelante y con condiciones
estado: propuesto
fecha: 2026-11-29
afecta: [CMP-004, CMP-024, CMP-046, TB-007, CTL-005, CTL-017, CTL-028, CTL-041, THR-005, THR-015, THR-029]
sustituye: null
---

## Contexto

CTL-005 prohíbe ejecutar PoC: el código se lee como texto (E5, CTL-028) y nunca se clona ni se
ejecuta (PLAN §5.3). Se evalúa un modo «reproducir para confirmar»: lanzar el PoC contra un
objetivo vulnerable desechable, sin salida de red, efímero, aislado, con tiempo y recursos
limitados y fuera de la red del producto. **Nunca contra sistemas de terceros.**

Qué aportaría al nivel:

- **A no**: A es explotación activa confirmada (KEV, SSVC `active`, aviso oficial). Que un PoC
  funcione en un laboratorio no es explotación en el mundo.
- **B sí, en un caso concreto**: un C con PoC `poc_unverified` (autor fuera de la lista de
  confianza, sin E1–E4) que E5 no puede confirmar leyendo. Una reproducción correcta sería una
  prueba más fuerte que E5. Sería una regla nueva, «E6: reproducido», solo de C a B, como E5.

## Decisión

**Más adelante, no en la v1.** CTL-005 se mantiene sin excepciones hasta que se cumplan todas estas
condiciones y Juan acepte un ADR que lo cambie:

1. F2 en vivo con su evaluación en verde, y la ficha (ADR-0031) y el auditor (ADR-0032) hechos.
2. **Datos que lo justifiquen**: medir durante 30 días cuántos C se quedan sin subir por falta de
   E5 y para cuántos existe una imagen oficial del producto en la versión vulnerable. Si son pocos,
   el laboratorio no compensa.
3. **Aislamiento fuerte, no un contenedor**: microVM por ejecución (Firecracker o Kata) o sesiones
   con aislamiento Hyper-V, **sin interfaz de red** (ni DNS ni metadatos), sin credenciales ni
   montajes del producto, en una suscripción o cuenta aparte de la del producto (CTL-041, TB-007).
4. **Objetivo desechable** desde una imagen oficial por digest; PoC por hash y solo tras pasar
   CTL-017; tiempo, CPU y memoria limitados; la microVM se destruye siempre.
5. **Salida mínima**: un veredicto con esquema (reproducido, no reproducido, no concluyente) y el
   hash de lo ejecutado. No se publican trazas ni artefactos del exploit.
6. **Activación manual por Juan para cada CVE.** Nada automático.
7. Revisión legal de Juan (fuera del repo) y revisión externa del aislamiento antes del primer uso.

## Alternativas descartadas

- **Container Apps con contenedores normales.** Un contenedor comparte kernel; un PoC con malware o
  un exploit de kernel salen de él. Y estaría en la red del producto.
- **gVisor solo.** Aísla mejor que un contenedor normal pero no es una VM; para código hostil
  conocido se prefiere una frontera de virtualización.
- **Ejecutar ya, aprovechando el laboratorio para todo.** Abre THR-029 sin datos de que haga falta.
- **Verificación con nuclei contra sistemas reales.** Escanear sistemas de terceros: no. La
  plantilla de nuclei es una señal de detección (ADR-0036) y la comprobación sobre sistemas propios
  la hace cada organización en su entorno.
- **No hacerlo nunca.** Descartable solo con los datos del punto 2; se decide con ellos.

## Consecuencias

- Amenaza nueva: THR-029 (escape, red, uso contra terceros). Control: CTL-041.
- Coste: una VM con virtualización anidada o un servicio de sesiones aisladas fuera del producto.
  **SIN VERIFICAR**; se mide antes de pedirlo y tiene que caber en D6 (100 €/mes en total).
- Cobertura limitada: muchos productos de las A y B (dispositivos de red, appliances) no tienen
  imagen oficial reproducible. Por eso se mide antes.
- Riesgo ético: marcar «reproducido» confirma a todos que el PoC funciona. El PoC ya es público y
  el veredicto no lleva el exploit, pero se valora en la revisión.

## Evidencia

Consultado el 2026-11-29:
- Azure Container Apps dynamic sessions, https://learn.microsoft.com/en-us/azure/container-apps/sessions:
  «Hyper-V isolation and optional network controls protect your environment»; contenedores
  propios en grupos de sesiones. El detalle de los controles de salida: SIN VERIFICAR.
- Firecracker, https://firecracker-microvm.github.io/: microVM sobre KVM, Apache-2.0.
- Kata Containers, https://katacontainers.io/: «lightweight virtual machines that seamlessly plug
  into the containers ecosystem», Apache-2.0.
- gVisor, https://gvisor.dev/docs/: «an application kernel that implements a Linux-like
  interface», no es una VM. Licencia: SIN VERIFICAR en esa página.
