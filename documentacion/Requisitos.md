# Cardano DevX Hackathon: requisitos completos

Fuentes: reglas oficiales (`alwaystrue.io/terms-hackathon`, actualizadas el 8/12/2026, **mandan sobre todo lo demás**), página del evento (`alwaystrue.io/hackathon`), slides y charla de kickoff (10/12/2026), anuncios de Discord y mails de Luma.

Todos los horarios oficiales están en UTC-0. Argentina = UTC-3.

> Ver también: [Índice](./README.md) · [Recomendaciones y estrategia](./Recomendaciones-y-Estrategia.md) · [Guía técnica y herramientas](./Guia-Tecnica-Herramientas.md)

---

## 1. El evento

- **Tema:** "Build DeFi on Cardano" (*"Build a business, not a demo"*). Vale cualquier idea con modelo de negocio viable; DeFi tiene el mejor product-market fit hoy en Cardano. Ejemplos sugeridos (cruzando auditoría AlphaGrowth + `ContractsLibrary`): campañas de recompensas con vesting, puntos de lealtad on-chain, revenue shares tokenizados, tesorería/nómina multisig, protocolos DAO, cuentas inteligentes para empresas, DEX/AMM, lending, stablecoins, escrow.
- **Modalidad:** online, todo pasa en Discord (`https://discord.gg/DFQgWhMYmy`).
- **Premios principales:** USD 10.000 (1.º), USD 6.000 (2.º), USD 4.000 (3.º). Total USD 20.000, financiado por IOG; probablemente se paga en ADA o en una stablecoin de Cardano (valor al momento de emisión). El premio se transfiere al representante elegido y se reparte dentro del equipo.
- **Incentivos adicionales:**
  - **Demeter:** plan **Flexible** gratuito para todos los equipos que compiten; **Pro I** para shortlist (~20 equipos); **Pro II** para ganadores.
  - **Cardano Foundation:** **USD 5.000** adicionales para **un equipo** elegido por AlwaysTrue (ganador o no) para pulir y llevar su producto a mainnet.
  - **AlwaysTrue:** soporte técnico y conexiones del ecosistema hacia mainnet para equipos prometedores.
- Todos los integrantes tienen que estar registrados individualmente en Luma (`https://luma.com/nbz5nwo6`) y unidos al Discord.

## 2. Cronograma

| Fecha (UTC) | Hora ARG | Qué pasa |
|---|---|---|
| 10/12 12:00 | 09:00 | Arranca el hackathon |
| 10/12 12:00 a 23:59 | 09:00 a 20:59 | **Formulario de kickoff:** nombre del equipo, nombre y mail de cada integrante, URL del repo público |
| 13/12 18:00 | 15:00 | **Cierre de entrega.** Formulario final: URL del repo, SHA del commit final, URL del front hosteado (opcional) |
| 14/12 | | Preselección |
| 15/12 | | Los preseleccionados presentan en una videollamada grabada |
| 15/12 18:00 | 15:00 | Los equipos que NO presentan suben el pitch en PDF al repo (único cambio posterior al cierre que se toma) |
| 20/12 18:00 | 15:00 | Aviso a ganadores |
| 28/12 12:00 | 09:00 | Fecha límite para reclamar premios |

- **Kickoff Form (abierto 10/12 12:00–23:59 UTC / 09:00–20:59 ARG):** https://docs.google.com/forms/d/e/1FAIpQLSegVWui6s4pAWd9X5dt6QIJjARy3jxmbyn_kNFPO9iVyn_aVw/viewform
- **Formulario final:** se publica en `https://alwaystrue.io/hackathon` y en `#announcements` de Discord (incluye encuesta de feedback de herramientas + URL del repo + SHA del commit final + URL opcional del front hosteado).
- **Tracking y fork automático:** los organizadores monitorean el repo durante todo el evento y el **13/12 a las 18:00 UTC (15:00 ARG)** un sistema automático hace **fork y bloquea** el estado a evaluar. **No cambiar la URL del repo y mergear todo a `main` antes del cierre.**

## 3. Requisitos del repositorio

- [ ] Repo **público en GitHub**, creado **después** del 10/12 12:00 UTC y público desde que se crea.
- [ ] No se aceptan proyectos empezados antes del hackathon ni código movido desde otro repo.
- [ ] **El primer commit tiene que ser el proyecto generado por `cardano-init`.**
- [ ] El proyecto tiene que usar **`cardano-init`** y **`contracts-library`** (su uso correcto es criterio de evaluación).
- [ ] Solo se evalúa el commit cuyo SHA se manda en el formulario final (debe estar mergeado en `main` antes del 13/12 18:00 UTC / 15:00 ARG).
- [ ] Si se decide frenar en el cierre sin participar de la fase de pitch (14–15/12), incluir `pitch/Pitch.pdf` ya dentro del commit final del 13/12.

## 4. Requisitos técnicos

- [ ] `just build` pasa.
- [ ] `just test` pasa, **incluidos los tests end-to-end en devnet**.
- [ ] Tests propios para nuestros validators (no alcanza con los generados).
- [ ] Validators **deployados en Cardano preprod**.
- [ ] El README lista las **direcciones de los scripts** y los **policy IDs** de preprod.
- [ ] El front corre contra preprod con **un solo comando documentado** (ejemplo: `just frontend`).
- [ ] El front trae un **`.env.example`**.
- [ ] El front acepta una **key de proveedor de preprod** que pasa quien lo corre (Blockfrost, Koios o Demeter).

## 5. README

- [ ] Integrantes del equipo.
- [ ] Resumen del proyecto.
- [ ] Direcciones de scripts y policy IDs en preprod.
- [ ] Cómo correr build, tests y front.
- [ ] Qué componentes ya existían o son open source, marcados claramente (solo se evalúa lo nuevo).

## 6. Pitch y presentación

- [ ] Pitch que muestre una **posible rentabilidad** del proyecto (ver `pitch/Pitch.md`).
- [ ] Si nos preseleccionan: presentación en videollamada grabada el 15/12.
- [ ] Si no nos preseleccionan: PDF del pitch en el repo antes del 15/12 18:00 UTC.
- [ ] La organización puede pedirle a cualquier equipo una entrevista de pitch grabada.

## 7. Criterios de evaluación

Jurado: Robertino Martinez (AlwaysTrue), Bora Oben (Cardano Foundation) y Santiago Carmuega (TxPipe); en la fase de negocio se suma Diego (TxPipe). Evalúan:

1. **Ejecución técnica:** arquitectura, calidad del código, ingeniería y calidad real de los tests.
2. **Innovación y aplicabilidad real:** viabilidad de negocio, quién paga, cómo genera ingresos y qué brecha real de Cardano resuelve.
3. **Completitud:** MVP funcional de punta a punta (conectar wallet en `preprod` y usar el producto).
4. **Seguridad:** resistencia del protocolo ante ataques eUTxO (el equipo de AlwaysTrue revisa vulnerabilidades).
5. **Herramientas:** uso correcto de `cardano-init` y `contracts-library`.

Las decisiones son finales. El sponsor puede retener premios si no hay suficientes entregas calificadas.

## 8. Originalidad y propiedad intelectual

- La entrega tiene que ser trabajo original. Lo preexistente u open source se marca claramente.
- No infringir derechos de terceros. Nada de malware ni contenido ofensivo.
- **Descalificación** si se intenta manipular la revisión automática o humana, incluidas instrucciones para revisores automáticos dejadas en el repo.
- El equipo conserva la propiedad. Se otorga una licencia mundial, gratuita, no exclusiva e irrevocable a los organizadores para usar la entrega con fines de promoción.
- No hay requisito de licencia ni de video demo (aunque tener un video de respaldo para la demo en vivo es muy recomendable).
- **Uso de IA / LLMs:** permitido sin penalización (confirmado en el kickoff), siempre que el código sea limpio y el README esté escrito para lectores humanos, no inflado ni con instrucciones dirigidas a revisores automáticos.

## 9. Elegibilidad y reclamo de premios (KYC)

- Mayores de 18 años.
- Quedan afuera: personas en jurisdicciones sancionadas (OFAC/ONU/UE/HMT) o cuyas wallets hayan transaccionado allí, residentes o ciudadanos de Singapur, ganadores previos de cualquier hackathon de Cardano, personal/familiares de IOG o AlwaysTrue, y jurados/voluntarios/admins.
- Una sola entrada por persona o equipo (nadie puede participar en dos proyectos). No hay máximo de integrantes; cada uno se registra individualmente.
- **Para reclamar un premio antes del 28/12 12:00 UTC (09:00 ARG):**
  - Nombre legal, dirección física y verificación de identidad (KYC).
  - Formulario fiscal (W-8BEN para no residentes de EE. UU., W-9 para residentes de EE. UU.).
  - Wallet compatible con Cardano y confirmación de recepción de un pago de prueba.
  - Firma de declaración de elegibilidad y releases de responsabilidad/publicidad.
  - Los ganadores asumen sus propios impuestos y fees de transacción/cambio. Ley aplicable: Estado de Nueva York (arbitraje individual JAMS).

---

## 10. Herramientas

### cardano-init

Genera el esqueleto del proyecto. Comando usado:

```bash
cardano-init --name devexhackathoncitax --on-chain aiken --off-chain meshjs --devnet yaci
```

Estructura que genera:

| Carpeta | Contenido |
|---|---|
| `on-chain/` | Validators (contratos, Aiken) |
| `off-chain/` | Construcción de transacciones (MeshJS) |
| `devnet/` | Chain local para tests de integración (Yaci DevKit) |
| `blueprint/` | Interfaz de contratos CIP-57 compartida |
| `spec/` | Especificación del protocolo |
| `Justfile` | `just build`, `just test`, `just clean` |

`cardano-init doctor` (dentro del proyecto) dice qué dependencias faltan y cómo instalarlas.

Instalación: `npx cardano-init`, el instalador de los releases de GitHub, `nix` o `cargo install`. En Windows el `.exe` puede quedar bloqueado por Application Control; en ese caso se puede correr dentro de Docker o WSL.

### contracts-library

Librería de contratos reutilizables de IOG (cada uno con parte on-chain y off-chain, spec y pruebas formales en Lean 4). Versiones preview hasta que se auditen.

- On-chain, en `aiken.toml`:
  ```toml
  [[dependencies]]
  name = "input-output-hk/contracts-library-aiken"
  version = "v0.2.0"
  source = "github"
  ```
- Off-chain:
  ```bash
  npm install @contracts-library/meshjs@next @meshsdk/core @meshsdk/core-cst
  ```
  (solo ESM, Node 22 o más)
- Tres formas de usarla: **Use** (parametrizar un contrato terminado), **Compose** (importar helpers de validación y off-chain), **Fork** (copiar y modificar).
- Catálogo (todo "en progreso"): linear vesting, DAO, settings, smart wallet, event-triggered assets (CIP-113).
