# MVP: Citax Vault — Arquitectura, Verificaciones y Plan de Ejecución

> Documento maestro de trabajo para el equipo **Citax** (Cardano DevX Hackathon 2026).
> Todo el equipo (incluidos quienes no tienen experiencia previa en blockchain) puede trabajar sobre este documento sin arrastrar contradicciones ni sorpresas técnicas.

---

## 1. Qué construimos y qué dominios resolvemos

**Producto:** **Citax Vault** — *Tesorería Multisig Programable, Cuentas Inteligentes Corporativas y Nómina Automatizada en Cardano.*
*(Equivalente a **Safe + Sablier** adaptado nativamente al modelo eUTxO de Cardano).*

### Dominios AlphaGrowth que atacamos directamente

| Dominio | Score Cardano (AlphaGrowth) | Problema real que resolvemos | Solución concreta en Citax Vault |
|---|---|---|---|
| **Dominio 3: Multisig & Treasury** | `43.8 / 100` | Equipos de Project Catalyst, DAOs y startups en Cardano manejan fondos en wallets de una sola persona o multisigs básicos sin coordinación de firmas ni pagos programados. | **Main Treasury (M-de-N):** Bóveda compartida que exige `M` de `N` firmas (coordinadas por `api-rust` como una cola de Pull Requests), con **Nómina lineal (`Vesting`)** y **Escrow por hitos (`milestone_escrow`)** fondeados en 1 transacción atómica. |
| **Dominio 4: Business Smart Accounts (Wallets)** | `50.0 / 100` | Las wallets comunes son "todo o nada": si un empleado, contratista o bot necesita un presupuesto operativo, darle acceso arriesga toda la caja. | **Operating Smart Account (1-de-1 con guardrails on-chain):** Cuenta operativa delegada con reglas inviolables en blockchain: tope por tx, tope por período, *cooldown*, lista blanca de destinatarios y tope de fee, controladas solo por el admin de la empresa. |

### Modelo de Negocio y Rentabilidad (para el Pitch)
* **Clientes reales hoy en Cardano:** Equipos financiados por **Project Catalyst** (cientos de equipos por ronda), DAOs, protocolos DeFi y agencias/startups Web3.
* **Cómo gana plata (modelo híbrido, parcialmente enforced on-chain):**
  1. **Fee on-chain automático (`protocol_fee_guard` + `milestone_escrow`):** `0.50%` (`50 bps`, configurable con timelock vía `Settings`, tope duro de 5% on-chain) sobre pagos de tesorería y liberación de hitos, cobrado automáticamente en el smart contract hacia la tesorería del protocolo.
  2. **Suscripción SaaS B2B (off-chain / futuro on-chain):** Plan *Starter* gratis (1 tesorería, hasta 3 firmantes) / Plan *Pro* **\$79/mes** (cuentas operativas ilimitadas, reglas avanzadas, nómina masiva, reportes contables CSV).
* **Por qué es viable en Mainnet sin fricción:**
  * **Cero trabas regulatorias de valores/custodia:** es software *non-custodial* (nunca tocamos claves privadas de los clientes).
  * **Cero dependencia de TVL/liquidez inicial:** funciona y cobra desde el primer equipo que lo usa.

---

## 2. Verificaciones Técnicas Previas (Problemas detectados y resueltos ANTES de programar)

Todas estas verificaciones fueron comprobadas directamente contra el código real instalado en el repositorio (`@contracts-library/meshjs@0.2.0`, `@meshsdk/core@2.0.1`, `@meshsdk/core-cst`, `on-chain/` y `off-chain/`):

| # | Qué verificamos | Hallazgo real | Decisión / Solución aplicada |
|---|---|---|---|
| **V1** | Versiones de `ContractsLibrary` en `on-chain` vs `off-chain` | `on-chain/aiken.toml` tenía `v0.1.0` y `off-chain/package.json` tenía `0.2.0`. | Ya actualizamos `on-chain/aiken.toml` a `v0.2.0` para que coincidan exactamente. |
| **V2** | Qué variante de `Settings` usar para `WalletConfig` | `settingsTypedScript` SOLO acepta `Constr(0, [_])` (1 campo), pero `WalletConfig` tiene **2 campos** (`members`, `threshold`). | Usar `settingsScript` (sin restricción de 1 campo) para `WalletConfig` y para `ProtocolSettings`. Evita fallos on-chain al lanzar Settings. |
| **V3** | Cómo funciona `Smart Wallet` con 1 operador vs M-de-N socios | `Smart Wallet` siempre exige el piso `threshold` de `WalletConfig`; las reglas `withdraw-0` **agregan** restricciones, no relajan M-de-N. | Patrón bancario real de 2 niveles: **Main Treasury** (`threshold: M` de `N`) + **Operating Smart Account** (`threshold: 1`, `admin: empresa`, blindada con reglas `withdraw-0`). |
| **V4** | Cómo se escriben reglas `withdraw-0` custom en Aiken | Verificado en `withdraw_zero.d.ts`: Conway/CIP-69 exige que toda regla en `spenders`/`depositors` implemente **`withdraw` Y `publish`** (`RegisterCredential` en `Mint`/`UpdatePermissions`, `UnregisterCredential` en `UpdatePermissions`/`Close`). | Nuestro `protocol_fee_guard.ak` implementa ambos handlers (`withdraw` + `publish`) verificando el NFT de la wallet y evitando desregistro malicioso en `Spend`. |
| **V5** | Composición atómica `Smart Wallet` → `Vesting` | Verificado en `smart_wallet.js` y `vesting.js`: `lockParts` solo emite un `output` con `InlineDatum(VestingDatum)`. Se puede combinar directamente con `spend.plutus` de `Smart Wallet` en **1 sola transacción**. | Nuestro builder `fundPayrollFromVault` arma 1 sola tx atómica que gasta de la tesorería, paga el fee y bloquea el stream de `Vesting`. |
| **V6** | Firmas parciales M-de-N en MeshJS v2 + CIP-30 | Verificado en `@meshsdk/wallet` y `@meshsdk/core-cst`: `wallet.signTx(txCbor, true)` (`partialSign = true`) agrega el VKey witness al CBOR sin alterar el cuerpo ni el hash de la tx. | `api-rust` solo almacena el `tx_cbor` actualizado y el historial de firmantes (`signed_by`). No necesita parsear CBOR complejo en Rust. |
| **V7** | Reuso de `off-chain` en el navegador (`front-react-vite`) | Verificado en `off-chain/src/contract.ts`: el entrypoint `"."` no importa `node:fs` y empaqueta `blueprint/plutus.json` vía `bundle-blueprint.mjs`. | `front-react-vite` importa directamente `devexhackathoncitax-off-chain` (entrypoint `"."`) para construir tx en el navegador con CIP-30. |
| **V8** | Vulnerabilidades de Cardano evaluadas por el jurado | Double satisfaction, fake Settings, wrong validity bound, admin lockout, fee abusivo. | `FeeTag` + `EscrowPayoutTag` contra double satisfaction; `settings_policy` en parámetros; `lower_bound >= deadline`; `Refund` libre de pausa; tope duro `fee_bps <= 500`. |
| **V9** | Herramientas instaladas en Windows | `node`, `cargo`, `wsl` y `docker` están presentes; falta verificar/instalar `aiken` (`v1.1.24`) y `just` (en Windows o WSL). | Primer paso técnico antes de codear: instalar `aiken v1.1.24` y `just` (y verificar que `just build` y `just test` corran verde). |

---

## 3. Matriz de Cumplimiento de Requisitos de la Hackatón

Verificado punto por punto contra `documentacion/Requisitos.md`, las 19 slides del kickoff y la charla del CEO de `alwaystrue`:

- [ ] **Repo público nuevo, primer commit `cardano-init`:** Cumplido (mantener todo mergeado en `main` antes del 13/12 18:00 UTC porque el bot hace fork automático).
- [x] **Kickoff Form enviado hoy (10/12 antes de 23:59 UTC / 20:59 ART)** *(confirmar que todos los miembros estén registrados en Luma y Discord)*.
- [ ] **`just build` pasa sin errores:** compila `on-chain` (`blueprint/plutus.json`) + `off-chain` (`dist/`).
- [ ] **`just test` pasa al 100%:** tests unitarios Aiken (propios + casos de ataque/rechazo) + tests unitarios Vitest (`off-chain`) + test end-to-end en **Yaci DevKit** (`just test-integration`).
- [ ] **Uso correcto de `cardano-init` y `ContractsLibrary`:** conserva intacto el contrato `blueprint/plutus.json` + `.env`, compone `Settings` + `Smart Wallet` + `Vesting`, y agrega 2 validadores propios (`protocol_fee_guard`, `milestone_escrow`).
- [ ] **Desplegado en Cardano `preprod`:** `ProtocolSettings`, una Main Treasury de demo, una Operating Smart Account, un stream de `Vesting` y un `milestone_escrow` desplegados en `preprod`, con **script addresses, policy IDs y tx hashes** en `README.md`.
- [ ] **Frontend ejecutable con 1 comando (`just frontend`) contra `preprod`** + `.env.example` aceptando key de `Blockfrost`, `Koios` o `Demeter` + versión hosteada (Vercel) en el formulario final.
- [ ] **README conciso y escrito para humanos** (sin relleno de IA): equipo completo, resumen claro, direcciones en `preprod`, cómo correrlo y qué es preexistente vs nuevo.
- [ ] **Pitch PDF (en inglés) orientado a rentabilidad** listo para `pitch/Pitch.pdf` / presentación en vivo el 15/12.

---

## 4. Arquitectura de los 4 Componentes del Repo

```text
[ front-react-vite (React + Vite + CIP-30 Wallet) ]
         │                                │
         │ (1) Construye y firma tx       │ (2) Coordina propuestas M-de-N
         │     usando off-chain (ESM)     │     y guarda metadata legible
         ▼                                ▼
[ off-chain/ (MeshJS v2 + @contracts-library/meshjs) ]   [ api-rust/ (Axum + SQLite/JSON) ]
         │
         │ Lee blueprint/plutus.json + .env (Yaci DevKit o Preprod Blockfrost/Demeter/Koios)
         ▼
[ Cardano Blockchain (Devnet local / Preprod) ]
   ├── ContractsLibrary (precompilados): Settings · Smart Wallet (+ reglas withdraw-0) · Vesting
   └── on-chain/ (Aiken nuevo): protocol_fee_guard · milestone_escrow
```

### 4.1 `on-chain/` (Aiken `v1.1.24`, Plutus `v3`)
Reemplaza `giftcard.ak` por:
* `lib/protocol_settings.ak` — Lectura y validación de `ProtocolSettings { pause_protocol, fee_bps, min_fee_lovelace, fee_collector }` + helpers de cálculo de fee y verificación de rango de tiempo.
* `validators/protocol_fee_guard.ak` — Regla `withdraw-0` + `publish` (CIP-69) para `Smart Wallet`.
* `validators/milestone_escrow.ak` — Validador `spend` para escrow de hitos con `Approve` / `Refund`.
* **Tests unitarios obligatorios (happy path + adversariales):**
  * `protocol_fee_guard`: gasto normal con fee exacto, gasto con `fee_bps = 0`, rechazo por protocolo pausado, rechazo por fee insuficiente, rechazo por intento de *double satisfaction* (tag equivocado), rechazo por desregistro durante `Spend`, aprobación de registro en `Mint` y desregistro en `Close`/`UpdatePermissions`.
  * `milestone_escrow`: aprobación por `payer`, aprobación por `arbiter`, rechazo por tercero no autorizado, rechazo por protocolo pausado en `Approve`, rechazo por *double satisfaction* (`OutputReference` equivocado), reembolso válido tras `deadline` (incluso pausado), rechazo de reembolso antes de `deadline` (verificando `lower_bound`).

### 4.2 `off-chain/` (TypeScript + MeshJS v2 + `@contracts-library/meshjs@0.2.0`)
Exporta funciones browser-safe en `src/index.ts`:
* `src/protocol-settings.ts` — `launchProtocolSettings`, `proposeProtocolSettings`, `applyProtocolSettings`, `readProtocolSettings`.
* `src/vault.ts` — `createVaultSettings`, `createVault` (registra reglas built-in + `protocol_fee_guard`), `depositToVault`, `buildVaultSpendTx`, `buildFundPayrollFromVaultTx` (atómica `Smart Wallet` → `Vesting`), `buildFundEscrowFromVaultTx`, `updateVaultRules`, `closeVault`.
* `src/payroll.ts` — `buildCreatePayrollTx`, `buildClaimPayrollTx`, `buildCancelPayrollTx`, `computeVestedPreview` (para mostrar en tiempo real cuánto tiene liberado el empleado).
* `src/escrow.ts` — `buildLockEscrowTx`, `buildApproveEscrowTx`, `buildRefundEscrowTx`.
* `src/cli.ts` — CLI para inicializar y desplegar en **Yaci DevKit** y en **`preprod`**, imprimiendo los hashes/addresses listos para `README.md`.
* `src/*.test.ts` + `src/integration.test.ts` — Tests unitarios Vitest + flujo E2E completo contra Yaci DevKit.

### 4.3 `api-rust/` (Rust + Axum + almacenamiento local persistente en archivo JSON/SQLite)
Responsabilidad acotada y de alto valor real (coordinación multisig + UX):
* `GET /health` — Estado y red activa.
* `GET /vaults` y `POST /vaults` — Registra metadata legible de tesorerías y cuentas operativas (nombre de empresa, tipo `treasury` | `smart_account`, `wallet_address`, `wallet_policy`, `settings_policy`, lista de miembros con alias, reglas activas).
* `GET /vaults/:id/proposals` y `POST /vaults/:id/proposals` — Crea una propuesta de gasto / nómina / escrow guardando `unsigned/partially_signed tx_cbor`, descripción, monto, destinatario, `threshold`, `signed_by: [keyHash1]`, `expires_at` y estado (`pending` | `ready` | `submitted` | `expired`).
* `POST /proposals/:id/sign` — Recibe el nuevo `tx_cbor` (ya con la firma adicional agregada vía `partialSign = true`) y el `signer_key_hash`, actualiza `signed_by` y pasa a `ready` al alcanzar `threshold`.
* `POST /proposals/:id/submitted` — Registra el `tx_hash` final confirmado en Cardano.
* `GET /streams` / `POST /streams` y `GET /escrows` / `POST /escrows` — Índice liviano de nóminas y hitos creados para mostrar rápido en el dashboard (sin reemplazar la verdad on-chain).

### 4.4 `front-react-vite/` (React 19 + Vite + TypeScript)
Interfaz limpia, rápida y demostrable en 90 segundos con **4 vistas** y conexión CIP-30 (`Lace`, `Eternl`, etc. en `preprod`):
1. **Onboarding / Crear Bóveda:** Elegir entre **Main Treasury (M-de-N)** o **Operating Smart Account (1-de-1 con límites)**, cargar miembros/operador y activar guardrails (límite por tx, límite por período, allowlist, fee cap + `protocol_fee_guard` automático).
2. **Dashboard de Bóveda y Reglas:** Saldo en vivo desde `preprod`, políticas on-chain activas, depósito rápido y botón de proponer gasto.
3. **Bandeja de Aprobaciones (Multisig PRs):** Lista de transacciones pendientes (`1/2 firmas`), botón **"Firmar propuesta"** (`partialSign = true`) y botón **"Enviar a Cardano"** al completar firmas, con link directo a **Preprod Cardanoscan**.
4. **Nómina (`Vesting`) & Hitos (`Milestone Escrow`):**
   * Vista Empresa: lanzar un sueldo gradual o un hito con fecha límite desde la tesorería.
   * Vista Colaborador: barra de progreso en tiempo real de lo devengado + botón **"Retirar sueldo"** (`claim`) o estado del hito.

---

## 5. Plan de Ejecución (10 al 13 de diciembre)

| Día | Hito | Verificación de cierre (Definition of Done) |
|---|---|---|
| **Día 1 (Hoy, 10 Dic)** | **Setup + Contratos On-chain** | 1. Enviar Kickoff Form antes de las **20:59 ART (23:59 UTC)**.<br>2. Instalar `aiken v1.1.24` y `just`.<br>3. Implementar `protocol_settings.ak`, `protocol_fee_guard.ak` y `milestone_escrow.ak` + todos los tests unitarios y adversariales.<br>4. `just build-on-chain` y `just test-on-chain` en verde. |
| **Día 2 (11 Dic)** | **Off-chain + Devnet E2E + API Rust** | 1. Implementar módulos `off-chain` (`protocol-settings`, `vault`, `payroll`, `escrow`, `cli`).<br>2. Pasar tests unitarios Vitest + **E2E completo en Yaci DevKit** (`just test` 100% verde).<br>3. Implementar endpoints de coordinación multisig en `api-rust`. |
| **Día 3 (12 Dic)** | **Frontend + Deploy en Preprod** | 1. Construir las 4 pantallas de `front-react-vite` con CIP-30 (`preprod`) y soporte de `Blockfrost` / `Demeter` / `Koios` vía `.env`.<br>2. Desplegar contratos y escenario de demo en **Cardano Preprod**.<br>3. Verificar flujo completo desde el navegador con 2 wallets reales en `preprod`. |
| **Día 4 (13 Dic — cierre 15:00 ART / 18:00 UTC)** | **Pulido, Seguridad, Docs y Entrega** | 1. Auditoría rápida de seguridad + verificación limpia de `just build`, `just test`, `just frontend`.<br>2. Completar `README.md` (conciso, con script addresses, policy IDs y equipo).<br>3. Hostear frontend (Vercel) + grabar video de respaldo.<br>4. Mergear todo a `main` y enviar formulario final antes de las **15:00 ART**.<br>5. *(14–15 Dic)* Armar `pitch/Pitch.pdf` en inglés y preparar la presentación de 20 min. |
