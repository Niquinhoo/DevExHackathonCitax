# Recomendaciones y estrategia — Cardano DevX Hackathon 2026

Síntesis de lo comunicado por los organizadores (slides #1–#19, charla en vivo de Robertino Martinez, anuncios en Discord) y el contexto del ecosistema Cardano (auditoría DeFi de AlphaGrowth) para maximizar nuestras chances de entrar en la **shortlist (~20 equipos de ~1.000 desarrolladores)**, competir por el podio y optar por los incentivos post-hackathon.

---

## 1. Cómo piensa el jurado

### Panel de jueces
- **Fase técnica y general:** Robertino Martinez (**AlwaysTrue**, `@theroberm`), Bora Oben (**Cardano Foundation**, `@boraonchain`), Santiago Carmuega (**TxPipe**, `@santicarmuega`).
- **Juez adicional en Business Phase:** Diego (**TxPipe**).

### Los 5 criterios y su peso práctico (según el kickoff)
1. **Innovación y aplicabilidad real (Negocio):** Es el criterio con mayor peso diferencial. El desafío explícito es *"Build a business, not a demo"*.
   - **No hace falta inventar un concepto que nadie entiende:** Robertino aclaró que inventar algo completamente abstracto suele jugar en contra porque es difícil validar si tiene mercado.
   - **Lo que más valoran:** tomar modelos de negocio ya probados en otros ecosistemas (Ethereum, Sui, Solana o finanzas tradicionales) y **adaptarlos bien a Cardano** donde hoy hay una brecha concreta.
   - **DeFi tiene ventaja:** técnicamente se puede construir otra cosa, pero DeFi es donde Cardano tiene hoy mejor product-market fit y mayor probabilidad de ganar.
2. **Completitud (MVP funcionando de punta a punta):**
   - Prefieren un **MVP acotado pero completo y usable** (donde el juez conecta su wallet en `preprod` y ejecuta el flujo principal sin romperse) antes que una arquitectura gigante a medio terminar.
   - Desplegar en `mainnet` suma apenas unos puntos extra y **no es requisito**; la diferencia real está en tener un producto sólido funcionando en **`preprod`**.
3. **Ejecución técnica:** Arquitectura limpia, código mantenible, tests reales (evalúan la **calidad** de los tests de validators, no que sean tests triviales que siempre pasan).
4. **Seguridad:** El equipo de AlwaysTrue (especialistas en seguridad de smart contracts) intentará encontrar huecos y robar fondos de los contratos. Si bien el negocio pesa más al elegir finalistas, entre dos proyectos igual de fuertes gana el que no tiene vulnerabilidades críticas.
5. **Uso correcto de las herramientas:** Uso genuino y bien diseñado de `cardano-init` (manteniendo el contrato de `blueprint/`, `.env`, `just build`/`just test`) y `ContractsLibrary` (Use / Compose / Fork).

---

## 2. Qué construir: brechas reales según el reporte de AlphaGrowth

El reporte de **AlphaGrowth** (Cardano PRIME, 78 páginas, 25 categorías) puntuó a Cardano DeFi en **51.3 / 100** (contra **96.3** de Ethereum y **72.3** de Sui). El kickoff destaca las categorías más débiles que se pueden atacar directamente componiendo contratos ya incluidos en `ContractsLibrary`:

| Categoría AlphaGrowth | Puntaje | Idea sugerida por la organización | Módulos de `ContractsLibrary` |
|---|---:|---|---|
| **Incentives & Points** | 28.8 | Campañas de recompensas con vesting (*Vested reward campaigns*) | `Vesting` + `Event-triggered assets` |
| **Incentives & Points** | 28.8 | Puntos de lealtad on-chain (*On-chain loyalty points*) | `Event-triggered assets` |
| **RWA & Tokenization** | 42.5 | Participación de ingresos tokenizada (*Tokenised revenue shares*) | `Event-triggered assets` + `Vesting` |
| **Multisig & Treasury** | 43.8 | Tesorería y nómina para equipos (*Team treasury and payroll*) | `Smart wallet` + `Vesting` |
| **Multisig & Treasury** | 43.8 | Protocolo gobernado por comunidad (*Community-run protocol*) | `DAO` + `Settings` |
| **Wallets** | 50.0 | Cuentas inteligentes para empresas (*Business smart accounts*) | `Smart wallet` + `Settings` |

Otras brechas estructurales mencionadas en el reporte de AlphaGrowth: UX de wallets multisig, vaults/bóvedas programables, liquidez concentrada/ALMs, gestión sistémica de incentivos y derivados.

### Filtro rápido para validar nuestra idea antes de programar
La idea que elijamos tiene que poder responder en 3 líneas concretas:
1. **Quién paga (cliente real):** qué usuario o protocolo paga y por qué nos elige frente a lo existente.
2. **Cómo gana dinero (modelo de ingresos):** fee por transacción, suscripción SaaS, porcentaje sobre volumen/tesorería, spread, etc., y con qué volumen cubre costos de infraestructura.
3. **Qué parte es on-chain y qué hace `ContractsLibrary`:** si la lógica no necesita garantías on-chain (ej. una lista de tareas en blockchain), pierde fuerza; tiene que aprovechar eUTxO y componer al menos un módulo de `ContractsLibrary` + validators propios.

---

## 3. Estrategia operativa durante los 4 días

### Fase 1: Hacking (10 al 13 de diciembre — prioridad 100% código)
- **Hoy 10/12 antes de las 20:59 ARG (23:59 UTC):** enviar el **Kickoff Form** con el repo público. Sin eso, su sistema automático no sigue el repo y no nos evalúan.
- **Tracking continuo y fork automático:** los organizadores monitorean el repo durante toda la hackathon y el **13/12 a las 18:00 UTC (15:00 ARG)** un sistema automático hace **fork y congela el estado**.
  - **Nunca cambiar la URL del repo.**
  - **No dejar código crítico en ramas sin mergear a `main`:** todo lo que se evalúa debe estar en `main` y coincidir con el **commit SHA** enviado en el formulario final.
  - Hacer commits progresivos y limpios (demuestra trabajo genuino construido durante el evento).
- **Orden sugerido de ejecución (rebanadas verticales):**
  1. Cerrar la idea + modelo de negocio + especificación corta en `spec/`.
  2. Reemplazar `giftcard` por nuestros validators en Aiken + tests unitarios (positivos y negativos) + `just build` verde.
  3. Integrar `off-chain` (MeshJS + `@contracts-library/meshjs`) + test end-to-end en Yaci DevKit (`just test` verde).
  4. Desplegar validators en **`preprod`**, registrar script addresses y policy IDs en `README.md`.
  5. Conectar `front-react-vite` (y `api-rust` si aporta valor real al producto) contra **`preprod`** con wallet CIP-30 + `just frontend` funcionando con `.env.example`.
  6. Opcional recomendado: publicar el front en Vercel/Netlify (URL hosteada para que los jueces lo prueben al instante) **además** de asegurar que `just frontend` lo reproduce localmente.
  7. Congelar feature-creep el domingo al mediodía para probar todo desde cero (clon limpio + `just build` + `just test` + `just frontend`), revisar el `README.md` y mandar el formulario final con margen.

### Fase 2: Business Phase (14 y 15 de diciembre)
- **14/12:** No se evalúan cambios de código posteriores al cierre del 13/12. Usar todo el día para armar el **pitch en inglés** (enfoque VC: problema, solución, demo en `preprod` + video de respaldo, arquitectura/seguridad, números de rentabilidad y roadmap a mainnet).
- **15/12:**
  - Si entramos a la **shortlist (~20 equipos)**: llamada grabada de ~20 minutos presentando negocio + demo + Q&A técnico/comercial.
  - Si **no** entramos a shortlist: subir `pitch/Pitch.pdf` al repo antes de las **18:00 UTC (15:00 ARG)** (único cambio aceptado tras el cierre).
- **Importante — Premios más allá del Top 3:**
  - **Cardano Foundation (USD 5.000 adicionales):** AlwaysTrue elige **un equipo** (puede ser ganador o no ganador con potencial) para llevar el producto a mainnet con semanas extra de pulido.
  - **AlwaysTrue:** mentoría técnica, revisión de arquitectura y conexiones con el ecosistema hacia mainnet para equipos con empuje.
  - **Demeter:** todos los participantes reciben plan **Flexible**; shortlist recibe **Pro I**; ganadores reciben **Pro II**.

---

## 4. Política sobre IA / LLMs y calidad de entrega

- **Uso de IA permitido:** Robertino confirmó explícitamente que no hay penalización por usar agentes o LLMs (*"we use them, we are fine with them"*).
- **Lo que SÍ penaliza o descalifica:**
  - **Descalificación inmediata:** dejar instrucciones ocultas o texto dirigido a evaluadores automáticos (*prompt injection* o mensajes para AI reviewers) en el repo, README o comentarios.
  - **Slop y README inflado:** los jueces revisan cientos de proyectos. El `README.md` debe ser **claro, directo y escrito para humanos** (no un ensayo de 15 páginas explicando serialización básica).
  - **Tests de juguete:** tests que no validan los casos de ataque/rechazo de los validators restan puntos en *Technical execution* y *Security*.

---

## 5. Checklist de errores críticos a evitar

- [ ] **No mandar el Kickoff Form hoy antes de las 20:59 ARG** → quedamos fuera de seguimiento/evaluación.
- [ ] **Dejar trabajo en una rama sin mergear** al cierre del 13/12 15:00 ARG → el fork automático no lo ve.
- [ ] **Olvidar el deploy en `preprod`** o no pegar las script addresses y policy IDs en `README.md`.
- [ ] **No documentar código preexistente/open-source** en `README.md` (solo se evalúa lo nuevo; lo preexistente debe declararse).
- [ ] **Hardcodear claves o endpoints privados** en lugar de leer `.env` y proveer `.env.example` limpio.
- [ ] **Dejar código muerto de `giftcard`** mezclado con el protocolo final (el `AGENTS.md` de `cardano-init` indica explícitamente reemplazar el ejemplo, no acumular encima).
- [ ] **Romper `just build` o `just test`** en los últimos commits antes de enviar el SHA final.
