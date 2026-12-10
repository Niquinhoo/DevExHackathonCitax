# Guía de la Hackatón Cardano DevX 2026 (Explicada Fácil)

Esta guía traduce y explica en español sencillo todo lo que hay que saber y hacer en la **Cardano DevX Hackathon 2026**, pensada para que cualquier integrante del equipo la entienda aunque **nunca haya trabajado con blockchain ni criptomonedas**.

---

## 1. ¿De qué trata la hackatón?

* **Nombre:** Cardano DevX Hackathon 2026 — *"Build DeFi on Cardano"* (Construí finanzas descentralizadas en Cardano).
* **Modalidad:** 100% online, organizada a través de **Discord** ([unirse acá](https://discord.gg/DFQgWhMYmy)).
* **Fechas:** Del **10 al 15 de diciembre de 2026**.
* **Premios:** **\$20,000 USD** repartidos entre los ganadores + becas y soporte técnico para lanzar el proyecto en la red real.
* **Organizadores:** `alwaystrue`, patrocinado por Input Output (IOG), con apoyo de Cardano Foundation y Demeter.

### ¿Qué significa "DeFi" y "Cardano" en palabras simples?
* **Cardano** es una red blockchain (una base de datos pública y descentralizada donde nadie puede falsificar transacciones ni registros).
* **DeFi (Finanzas Descentralizadas)** son aplicaciones financieras (como pagos, recompensas, tesorerías, inversiones o billeteras inteligentes) que funcionan sobre reglas programadas en código, sin depender de un banco tradicional como intermediario.

---

## 2. ¿Qué esperan que construyamos?

La consigna principal es: **"Construí un negocio, no solo una demo"**.
No buscan un juguete técnico sin sentido, sino un proyecto que pueda funcionar en el mundo real (**mainnet**) y generar ingresos.

Para que la idea cierre como negocio, tiene que responder 3 preguntas claras:
1. **¿Quién paga? (Un cliente real):** Quiénes son los usuarios y por qué elegirían tu aplicación en lugar de lo que ya existe.
2. **¿Cómo gana dinero? (Modelo de ingresos):** Por comisiones (*fees*), diferencias de precio (*spreads*), suscripciones, etc. Hay que mostrar cómo el proyecto se sostiene y cubre sus costos.
3. **¿Por qué ahora? (Un hueco real en el mercado):** Construir algo que hoy le falte a Cardano, no copiar una app que ya existe.

### Ideas de aplicaciones recomendadas (y qué significa cada una)
Una auditoría (*AlphaGrowth DeFi Audit*) detectó las áreas donde a Cardano le faltan más herramientas. La organización sugiere construir alguna de estas usando piezas ya armadas de `ContractsLibrary`:

* **Incentivos y Puntos (categoría más débil, 28.8/100):**
  * **Campañas de recompensas con liberación gradual (*Vested reward campaigns*):** Por ejemplo, premiar a usuarios o colaboradores con tokens que se van desbloqueando de a poco en el tiempo (*Vesting*) o cuando ocurre un evento (*Event-triggered assets*), para evitar que vendan todo el primer día.
  * **Puntos de lealtad en blockchain (*On-chain loyalty points*):** Como las millas o puntos de un comercio, pero transparentes y verificables en blockchain, que se activan ante ciertos eventos.
* **Activos del Mundo Real y Tokenización (*RWA & Tokenization*, 42.5/100):**
  * **Participaciones de ingresos tokenizadas (*Tokenised revenue shares*):** Representar digitalmente el derecho a cobrar una parte de los ingresos de un negocio o proyecto, liberándose según eventos o calendarios.
* **Tesorería y Firmas Múltiples (*Multisig & Treasury*, 43.8/100):**
  * **Tesorería y sueldos de equipos (*Team treasury and payroll*):** Una caja común de una empresa o equipo donde los pagos requieren aprobación segura (*Smart wallet*) y se liberan en fechas pactadas (*Vesting*).
  * **Protocolo manejado por la comunidad (*Community-run protocol*):** Una organización donde las decisiones y configuraciones se votan entre miembros (*DAO* + *Settings*).
* **Billeteras (*Wallets*, 50.0/100):**
  * **Cuentas inteligentes para empresas (*Business smart accounts*):** Billeteras con reglas de negocio (límites, permisos, configuraciones).

---

## 3. Las herramientas que vamos a usar (sin empezar de cero)

No hace falta inventar todo desde cero. La hackatón te da un kit de 3 piezas:

1. **Aprender lo básico (`developers.cardano.org`):**
   * Portal oficial con guías prácticas paso a paso sobre cómo funciona Cardano, sus transacciones y seguridad.
2. **Generar el proyecto (`cardano-init`):**
   * [github.com/input-output-hk/cardano-init](https://github.com/input-output-hk/cardano-init)
   * Es un generador automático: con un solo comando te crea toda la estructura del proyecto (contratos en blockchain, código del servidor/web y una red de pruebas local) lista para compilar y probar.
3. **Usar contratos ya hechos (`ContractsLibrary`):**
   * [github.com/input-output-hk/contracts-library](https://github.com/input-output-hk/contracts-library)
   * Es una biblioteca de piezas ya programadas y estandarizadas (como bloques de Lego: *Vesting*, *Smart wallet*, *DAO*, *Settings*, etc.). Podemos usarlas tal cual, combinarlas o adaptarlas.

---

## 4. Paso a paso y fechas clave

> **Importante sobre horarios:** La organización publica todo en horario **UTC**. A continuación tenés ambos horarios: **UTC** y **hora de Argentina (ART, UTC-3)**.

### HOY — 10 de diciembre: Primeros pasos obligatorios
1. **Unirse al Discord oficial:** [discord.gg/DFQgWhMYmy](https://discord.gg/DFQgWhMYmy). Ahí salen todos los anuncios, dudas y soporte técnico.
2. **Registrarse individualmente:** Cada integrante del equipo debe completar su registro personal en la hackatón.
3. **Crear el proyecto con `cardano-init`:** Generar la base del proyecto. Ese **tiene que ser el primer commit** del repositorio (no vale usar un proyecto viejo).
4. **Subirlo a un repositorio público en GitHub:** El repositorio debe ser público desde el minuto cero.
5. **Enviar el formulario de inicio (*Kickoff form*):**
   * **Fecha límite:** Hoy **10 de diciembre hasta las 23:59 UTC** (**20:59 hora Argentina**).
   * **Qué pide:** Nombre del equipo, nombre y email de cada integrante, y el link del repositorio de GitHub.

### Del 10 al 13 de diciembre: Fase de Construcción (*Hacking Phase*)
* En esta etapa el foco es **el código y que funcione** (el pitch de negocio viene después).
* Hay que programar la lógica en blockchain (validadores), subirlos a la red de pruebas (**preprod**), escribir tests automáticos y armar una interfaz web (**frontend**) para poder usarla.

### 13 de diciembre — Entrega Final (*Submission deadline*)
* **Fecha límite:** **13 de diciembre a las 18:00 UTC** (**15:00 hora Argentina**).
* **Qué se entrega:** Un formulario final con:
  * Link del repositorio.
  * El código identificador del último commit (*commit SHA*).
  * Link al frontend si lo subieron a internet (es opcional).
* **Nota clave:** Si el equipo decide **no** participar en la fase de presentaciones en vivo (14–15 dic), **igual puede ganar**, pero tiene que dejar el **PDF del pitch dentro de ese commit final**.

### 14 y 15 de diciembre: Fase de Negocio (*Business Phase* — Opcional)
* **14 de diciembre:** Los equipos que siguen en carrera preparan su presentación (pitch) explicando cómo el proyecto puede ser rentable. El jurado elige a los finalistas (*shortlist*).
* **15 de diciembre:**
  * Los finalistas hacen una **presentación en vivo grabada de ~20 minutos**.
  * El resto de los equipos tiene tiempo hasta las **18:00 UTC (15:00 ART)** para subir su PDF del pitch al repositorio.

### Cierre y Premios
* **Antes del 20 de diciembre (18:00 UTC / 15:00 ART):** Se anuncia a los ganadores.
* **Hasta el 28 de diciembre (12:00 UTC / 09:00 ART):** Plazo para que los ganadores verifiquen su identidad y reclamen el premio.

---

## 5. Checklist: ¿Qué tiene que tener el repositorio para aprobar?

Cuando el jurado revise nuestro repositorio en GitHub, va a verificar estos 8 puntos:

- [ ] **Proyecto nuevo y público:** Creado después del 10 de dic a las 12:00 UTC (09:00 ART), público desde el inicio.
- [ ] **Primer commit con `cardano-init`:** El historial de Git debe arrancar con la plantilla generada por esa herramienta.
- [ ] **Compilación y tests pasando:** Al ejecutar `just build` y `just test` todo debe funcionar sin errores, incluyendo pruebas completas (*end-to-end*) en la red local (*devnet*).
- [ ] **Tests propios:** Pruebas escritas específicamente para nuestros contratos/validadores.
- [ ] **Subido a la red de pruebas (`preprod`):** Los contratos deben estar desplegados en `preprod`, y sus direcciones (*script addresses* y *policy IDs*) anotadas en el archivo `README.md`.
- [ ] **`README.md` claro:** Debe listar a los integrantes del equipo y explicar qué hace el proyecto.
- [ ] **Frontend con un solo comando:** La web debe conectarse a `preprod` y levantarse con un único comando documentado (por ejemplo, `just frontend`).
- [ ] **Archivo `.env.example`:** Debe incluir un archivo de ejemplo de configuración donde cualquiera pueda poner su clave de acceso a `preprod` (por ejemplo, una clave gratuita de **Demeter**).

---

## 6. Premios, Jurado y Reglas

### Premios en efectivo (\$20,000 USD)
* **1° puesto:** \$10,000 USD
* **2° puesto:** \$6,000 USD
* **3° puesto:** \$4,000 USD

### Beneficios extra para todos
* **Demeter (infraestructura en la nube para Cardano):** Plan *Flexible* gratis para todos los que compitan; plan *Pro I* para finalistas; plan *Pro II* para ganadores.
* **Cardano Foundation (\$5,000 extra):** Premio adicional de **\$5,000** para un equipo (elegido por `alwaystrue`) para ayudarlo a lanzar su producto en la red real (*mainnet*).
* **alwaystrue:** Acompañamiento técnico para llevar proyectos prometedores hasta *mainnet*.

### ¿Quiénes son los jueces y qué evalúan?
* **Jurado:** Robertino Martinez (`alwaystrue`), Bora Oben (`Cardano Foundation`) y Santiago Carmuega (`TxPipe`).
* **Los 5 criterios de evaluación** *(solo se evalúa lo construido durante la hackatón)*:
  1. **Ejecución técnica:** Arquitectura, orden y calidad del código.
  2. **Innovación:** Qué tan original es la idea y qué tan útil es en el mundo real.
  3. **Nivel de completitud:** ¿El proyecto está terminado y funciona de punta a punta?
  4. **Seguridad:** ¿El protocolo protege bien los fondos y evita errores críticos?
  5. **Uso de herramientas:** ¿Usa correctamente `cardano-init` y `ContractsLibrary`?

### Reglas de juego limpio (*Fair Play*)
* **Prohibido código previo propio:** No se aceptan proyectos empezados antes de la hackatón (ni aunque los copies a un repo nuevo).
* **Código abierto externo:** Se puede usar código *open-source* de terceros, pero hay que aclararlo y citarlo explícitamente.
* **Escribir para humanos, no para bots:** Si ponés instrucciones en el repo dirigidas a herramientas automáticas de revisión (por ejemplo, intentos de manipular evaluadores con IA), el proyecto queda **descalificado**.
* **Una entrega por equipo:** El equipo decide cómo repartir el premio.
* **Reglas oficiales:** Ante cualquier duda, mandan los términos legales en [alwaystrue.io/terms-hackathon](https://alwaystrue.io/terms-hackathon).

---

## 7. Mini Glosario para no perderse

* **Blockchain:** Registro digital público donde las transacciones quedan guardadas de forma segura e inalterable.
* **Mainnet:** La red principal y real de Cardano, donde el dinero y los tokens tienen valor real.
* **Preprod (Pre-production):** Una red de pruebas pública casi idéntica a la real, pero con dinero ficticio (sin valor real) para probar antes de lanzar.
* **Devnet:** Una mini-red privada que corre en tu propia computadora para hacer pruebas rápidas sin depender de internet.
* **Validador / Smart Contract (Contrato inteligente):** Programa que vive en la blockchain y define las reglas de cuándo se puede mover o usar dinero/activos.
* **Token / Asset:** Un activo digital creado en la blockchain (puede representar puntos, acciones, dinero, entradas, etc.).
* **Policy ID y Script Address:** Son como el "DNI" de un token o la "dirección bancaria" de un contrato inteligente dentro de la blockchain.
* **Vesting:** Regla que bloquea fondos y los va liberando de a poco según pasa el tiempo o se cumplen condiciones.
* **Multisig / Smart Wallet:** Billetera que requiere reglas especiales (por ejemplo, que 2 de 3 socios firmen para aprobar un pago).
* **DAO:** Organización manejada por reglas en código y votaciones entre sus miembros, sin un jefe central.
* **Demeter:** Plataforma en la nube (como AWS o Vercel, pero para Cardano) que te da acceso fácil a la red sin instalar servidores pesados.
* **Commit SHA:** El código único que identifica una versión exacta guardada en GitHub.

---

## Links útiles
* **Discord de la hackatón:** https://discord.gg/DFQgWhMYmy
* **Página oficial:** https://alwaystrue.io/hackathon
* **Reglas oficiales:** https://alwaystrue.io/terms-hackathon
* **Contacto:** `contact@alwaystrue.io`
