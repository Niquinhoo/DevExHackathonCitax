# Guía técnica y herramientas — `cardano-init`, `ContractsLibrary` y `preprod`

Referencia técnica basada en la arquitectura generada en este repo, las especificaciones oficiales de [`input-output-hk/contracts-library`](https://github.com/input-output-hk/contracts-library) y [`input-output-hk/cardano-init`](https://github.com/input-output-hk/cardano-init), y las reglas del hackathon.

---

## 1. Contrato de arquitectura de `cardano-init` (reglas que NO debemos romper)

El criterio **Tools** evalúa que usemos bien la estructura generada por `cardano-init`. Respetar estas 5 reglas (ver [`AGENTS.md`](../AGENTS.md)):

1. **`blueprint/plutus.json` es el único puente on-chain → off-chain:** `on-chain` genera `blueprint/plutus.json` (CIP-57) al compilar; `off-chain` lo consume. No hardcodear CBOR ni importar fuentes de `on-chain` desde otros directorios.
2. **Degradación limpia si falta `plutus.json`:** `plutus.json` es un artefacto de build (no se edita a mano; se regenera con `just build`).
3. **`.env` raíz es la costura de conexión:** `CARDANO_NETWORK=preprod` controla la red activa. Cuando corre un devnet local (`INDEXER_URL` poblado), los componentes se conectan automáticamente al devnet; cuando está vacío, caen al proveedor público (`DEMETER_API_KEY` / Blockfrost / Koios). No cablear URLs a mano dentro del código.
4. **Recetas `just` independientes y agregadas:** `just build`, `just test` y `just clean` desde la raíz deben pasar siempre de punta a punta; `just frontend` debe levantar el front contra `preprod` con un solo comando.
5. **Especificación viva en `spec/`:** cada cambio en un validator debe reflejarse en su documento de `spec/` (actores, assets, datums, redeemers, transacciones e invariantes). Reemplazar `spec/giftcard.md` y `on-chain/validators/giftcard.ak` por nuestro protocolo real.

---

## 2. Catálogo de `ContractsLibrary` (qué existe realmente hoy)

`ContractsLibrary` ofrece dos paquetes acoplados por versión:
- **On-chain (Aiken):** `input-output-hk/contracts-library-aiken` (predicados de validación, tipos y helpers de autorización).
- **Off-chain (TypeScript / MeshJS):** `@contracts-library/meshjs` (builders de transacciones con validadores compilados incluidos; ESM-only, requiere Node.js >= 22).

> **Alerta detectada en este repo:** actualmente [`on-chain/aiken.toml`](../on-chain/aiken.toml) tiene `input-output-hk/contracts-library-aiken` en **`v0.1.0`**, mientras que [`off-chain/package.json`](../off-chain/package.json) tiene `@contracts-library/meshjs` en **`0.2.0`**. El README oficial de `ContractsLibrary` indica que ambos paquetes se publican bajo la **misma versión** y cada release de npm apunta al mismo tag de Aiken. Verificar al compilar si corresponde alinear `aiken.toml` a `v0.2.0` (o mantenerlos sincronizados).

### Tres formas válidas de consumirla
1. **Use:** parametrizar un contrato terminado y desplegarlo directamente desde el builder off-chain.
2. **Compose:** importar predicados de validación en Aiken (`contracts_library/<contrato>/`) y helpers off-chain para construir un protocolo propio encima.
3. **Fork:** copiar módulos y adaptarlos a reglas específicas de nuestro negocio (documentando claramente qué se tomó de la librería).

### Los 5 contratos disponibles en el catálogo

| Contrato | Categoría | Qué hace | Piezas clave / composabilidad |
|---|---|---|---|
| **Linear Vesting** (`vesting/linear`) | DeFi | Bloquea un bundle arbitrario de ADA + tokens nativos y libera linealmente entre `start_time` y `end_time` (sin cliff). Permite retiros parciales; tras `recovery_time > end_time`, el `locker` recupera lo no reclamado. | Datum inmutable (CIP-32 inline); `beneficiary` y `locker` son `Credential` pluggables (clave, multisig, DAO o smart wallet). |
| **Settings** (`settings`) | Building block | Gestiona parámetros globales de un protocolo en un único UTxO protegido por un NFT one-shot. Divide roles en `propose_auth` y `apply_auth` con `apply_delay` obligatorio antes de aplicar cambios. | Se lee vía **reference input** sin gastar el UTxO (ya viene integrado en el ejemplo inicial del repo con `pause_protocol`). Permite pausa de emergencia, fees dinámicos o cambio de umbrales. |
| **Smart Wallet** (`smart_wallet`) | Building block | Bóveda/cuenta on-chain con piso base M-de-N (miembros y umbral leídos desde un Settings UTxO externo) + scripts delegados **withdraw-0** para gastar (`spenders`: límites, timelocks, allowlists) y depositar (`depositors`). | Roles: `admin` (parámetro), `depositors`, `members` (M-de-N) y `spenders`. Ideal para tesorería, nómina y cuentas empresariales. |
| **DAO** (`dao`) | Governance | Gobernanza con staking de tokens (`stake`), ciclo de propuestas `Draft → Voting → Tally → Closed` (`proposal`), votos ponderados en lote (`vote`) y ejecución mediante *effect scripts* vía **withdraw-0**. | Lee umbrales y tiempos desde un Settings UTxO; evita doble voto congelando el máximo comprometido (*stake locks*). |
| **Event-Triggered Assets** (CIP-113) | Token standard | Bonos / activos programables respaldados por bóvedas de ADA con certificados CIP-113 (holder-staked en PLB) que avanzan por etapas y emiten cupones (`cNt`) canjeables por *burn-to-pay* (auto-reclamo o disparados por el emisor con opt-in). | Útil para revenue shares tokenizados, bonos con cupones, campañas de recompensas o lealtad con redención verificable. |

### Reglas de composabilidad de `ContractsLibrary` (`ARCHITECTURE.md`)
Al escribir nuestros propios validators en Aiken, seguir el mismo estándar de la librería (los jueces valoran la composabilidad):
- **SÍ validar:** propiedades de nuestros propios UTxOs (valor, datum, dirección), autorización de la acción (`Credential`: firma de clave o invocación de script), rango de validez temporal, presencia/propiedades de UTxOs o tokens relacionados y valor mínimo esperado.
- **NO asumir (salvo estricta necesidad):** cantidad exacta total de inputs/outputs de la transacción, valor total de la transacción, conjunto exacto de firmantes (verificar *presencia* del firmante requerido, no igualdad exacta) ni ausencia de UTxOs/tokens ajenos.
- **Autorización pluggable (`Credential`):** modelar roles como `Credential` (public-key hash o script hash vía withdraw-0) permite componer nuestros contratos con `Smart Wallet`, `DAO` o `Settings` sin reescribir lógica.

---

## 3. Checklist de seguridad on-chain (eUTxO / Aiken)

El jurado incluye especialistas en seguridad que probarán romper nuestros contratos. Todo validator propio debe contemplar y tener **tests negativos explícitos** para:

- [ ] **Autorización real:** toda acción privilegiada verifica `extra_signatories` o invocación de script (`Credential`), nunca confía solo en un campo del datum.
- [ ] **Doble satisfacción (*double satisfaction*):** si el validator chequea pagos a un destinatario o continuaciones de estado, vincular cada output a su input (por ejemplo, taggeando el datum con `OutputReference`, usando thread NFT único o validando agregación).
- [ ] **Integridad del datum y continuación:** validar que el datum inline de salida preserve los campos inmutables, que no haya *datum hash* sin datos si el protocolo requiere CIP-32 inline, y que el NFT de estado nunca se separe ni se duplique.
- [ ] **Validación de minting/burning:** chequear **exactamente** qué política y qué cantidades se mintean/queman (evitar minting de tokens extra bajo la misma política).
- [ ] **Rango de validez temporal (`validity_range`):** usar la cota segura según dirección (cota inferior para verificar que *ya pasó* un tiempo como un unlock/claim; cota superior para verificar que *todavía estamos antes* de un vencimiento).
- [ ] **Pausa / gobernanza vía `Settings`:** si usamos `Settings` como reference input, autenticarlo por su `(settings_policy, settings_token_name)` parametrizados, nunca por dirección sola.
- [ ] **Min-ADA y assets colados (*dust / smuggled tokens*):** evitar que un atacante inyecte tokens basura en un UTxO de estado hasta volverlo ingastable por límite de tamaño/min-ADA.
- [ ] **Contención de UTxOs (concurrencia):** diseñar el modelo de UTxOs para que múltiples usuarios no compitan por un único UTxO global en cada operación (usar UTxOs por usuario/posición y dejar UTxOs globales como `Settings` en modo **reference input** de solo lectura).

---

## 4. Deploy en `preprod` y proveedores (Demeter / Blockfrost / Koios)

### Qué exige el hackathon
1. **Validadores desplegados en Cardano `preprod`**, con las **script addresses** y **policy IDs** documentados en la tabla de [`README.md`](../README.md).
2. **Frontend** ejecutable contra `preprod` con `just frontend`, leyendo configuración desde `front-react-vite/.env` (copia de `front-react-vite/.env.example`) y aceptando una API key externa de **Blockfrost**, **Koios** o **Demeter**.
3. **Wallets de prueba (`preprod`):** usar siempre una seed phrase descartable de testnet (`off-chain/.env.local`, gitignored) y fondear tADA desde el [faucet oficial de Cardano preprod](https://docs.cardano.org/cardano-testnets/tools/faucet/). **Nunca commitear mnemonics ni API keys.**

### Cómo configurar Demeter para `preprod`
En [console.demeter.run](https://console.demeter.run/):
1. Ir a **Ports** → **`+ New port`**.
2. Seleccionar **Port:** `Blockfrost` (nota: Demeter ofrece `Kupo`, `UTxORPC`, `Ogmios`, `Submit Api`, `Blockfrost` y `Trp`; **no** ofrece Koios).
3. Seleccionar **Type:** `cardano-preprod` → **`DEPLOY`**.
4. Abrir el puerto creado para copiar el endpoint/API key (no usar el `CREATE API KEY` de *Settings*, que es para gestión de cuenta).
5. Todos los equipos inscriptos tienen acceso al plan gratuito **Flexible** de Demeter; alternativa directa para empezar sin fricción: crear una key gratuita de `preprod` en [blockfrost.io](https://blockfrost.io/) o usar el endpoint público de Koios `preprod`.

---

## 5. Requisitos de entorno local (Windows / WSL)

Para correr `just build`, `just test`, `just frontend` y `just api` en esta máquina:

| Herramienta | Requisito | Uso en el repo |
|---|---|---|
| **Node.js** | `>= 22` (ESM-only para `@contracts-library/meshjs`) | `off-chain/`, `front-react-vite/`, `devnet/` |
| **Aiken** | `v1.1.24` (pineado en `on-chain/aiken.toml`) | `just build-on-chain`, `just test-on-chain` |
| **just** | Última estable (`winget install Casey.Just`) | Orquestación de tareas desde `Justfile` |
| **Rust / Cargo** | Estable (`rustup`) | `just api` (`api-rust/` con Axum) |
| **Yaci DevKit** | Java / Docker o instalación vía `cardano-init doctor` | `just test-integration` (`devnet/`) |

> **Nota para Windows:** `devnet/scripts/devnet-test.sh` es un script Bash y `Justfile` usa sintaxis POSIX (`&&`, `rm -f`). En Windows conviene correr `just` dentro de **WSL** (o con Git Bash como shell de `just`) y ejecutar `npx cardano-init doctor` dentro de la raíz del proyecto para validar exactamente qué falta instalar.

---

## 6. Estado actual del repositorio frente al checklist

Auditoría inicial del commit `126e8a7`:

- **Ya listo:**
  - Primer commit generado con `cardano-init 0.6.1` (`--contracts-library --devnet yaci`).
  - `CARDANO_NETWORK=preprod` en `.env`.
  - Estructura completa: `on-chain/`, `off-chain/`, `devnet/`, `front-react-vite/`, `api-rust/`, `documentacion/`, `pitch/`.
  - `.env.example` en `front-react-vite/`, `off-chain/` y `api-rust/`.
  - Recetas `just frontend` y `just api` en `Justfile`.
  - Sección de componentes preexistentes en `README.md`.
- **Pendiente / a revisar:**
  - Verificar alineación de versión entre `on-chain/aiken.toml` (`contracts-library-aiken v0.1.0`) y `off-chain/package.json` (`@contracts-library/meshjs 0.2.0`).
  - Definir la idea DeFi, reemplazar el ejemplo `giftcard` y escribir tests propios + `spec/`.
  - Ejecutar y dejar en verde `just build` y `just test` (incluyendo Yaci DevKit end-to-end).
  - Desplegar validators en `preprod` y completar tabla de script addresses y policy IDs en `README.md`.
  - Conectar `front-react-vite` con wallet CIP-30 + transacciones reales contra `preprod`.
  - Completar tabla de integrantes y resumen del proyecto en `README.md`.
  - Enviar **Kickoff Form** hoy 10/12 antes de las **20:59 ARG**.
