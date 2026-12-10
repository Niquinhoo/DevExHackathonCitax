# Cardano DevX Hackathon: requisitos completos

Fuentes: reglas oficiales (alwaystrue.io/terms-hackathon, actualizadas el 8/12/2026, mandan sobre todo lo demás), página del evento (alwaystrue.io/hackathon) y los mails de Luma. El desafío y las novedades se publican en el Discord del evento.

Todos los horarios oficiales están en UTC-0. Argentina = UTC-3.

---

## 1. El evento

- **Tema:** "Build DeFi on Cardano". Vale cualquier idea DeFi. Ejemplos que dan: DEX/AMM, lending, stablecoins, lanzamiento de tokens y vesting, tesorerías de DAO, smart wallets multisig, yield y staking, pagos y escrow.
- **Modalidad:** online, todo pasa en Discord.
- **Premios:** USD 10.000 (1.º), 6.000 (2.º), 4.000 (3.º). Total 20.000, financiado por IOG; probablemente se paga en ADA o en una stablecoin de Cardano. El premio se reparte dentro del equipo.
- Todos los integrantes tienen que estar registrados en Luma y unidos al Discord.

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

Los links de los formularios se publican en la página del evento cuando se abren.

## 3. Requisitos del repositorio

- [ ] Repo **público en GitHub**, creado **después** del 10/12 12:00 UTC y público desde que se crea.
- [ ] No se aceptan proyectos empezados antes del hackathon ni código movido desde otro repo.
- [ ] **El primer commit tiene que ser el proyecto generado por `cardano-init`.**
- [ ] El proyecto tiene que usar **`cardano-init`** y **`contracts-library`** (su uso correcto es criterio de evaluación).
- [ ] Solo se evalúa el commit cuyo SHA se manda en el formulario final.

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

Jurado de 1 a 3 personas. Evalúan:

1. **Ejecución técnica:** arquitectura, calidad del código, ingeniería.
2. **Innovación y aplicabilidad real.**
3. **Completitud:** qué tan terminado está.
4. **Seguridad.**
5. **Herramientas:** uso correcto de `cardano-init` y `contracts-library`.

## 8. Originalidad y propiedad intelectual

- La entrega tiene que ser trabajo original. Lo preexistente u open source se marca claramente.
- No infringir derechos de terceros. Nada de malware ni contenido ofensivo.
- **Descalificación** si se intenta manipular la revisión automática o humana, incluidas instrucciones para revisores automáticos dejadas en el repo.
- El equipo conserva la propiedad. Se otorga una licencia mundial, gratuita, no exclusiva e irrevocable a los organizadores para usar la entrega con fines de promoción.
- No hay requisito de licencia ni de video demo. Las bases no dicen nada sobre el uso de IA.

## 9. Elegibilidad

- Mayores de 18.
- Quedan afuera: residentes de Singapur, ganadores previos de cualquier hackathon de Cardano, personas sancionadas, y personal de IOG/AT y jurados.
- Una sola entrada por persona o equipo. No hay máximo de integrantes; cada uno se registra individualmente.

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
