# Plan Profundo de Ingeniería, Seguridad e Innovación — Citax Vault

> Guía operativa paso a paso (Día 1 al Día 4) para construir **Citax Vault** sin arrastrar deuda técnica, evitando los fallos clásicos de Cardano/MeshJS/Windows y diferenciándonos de los ~200–300 equipos competidores.

---

## 1. Cómo innovamos de verdad (por qué Citax Vault mejora ampliamente el ecosistema)

Robertino Martinez (juez) dejó claro: *"No inventen un modelo de negocio abstracto; tomen modelos probados y adáptenlos a Cardano mejorándolos."*
En Ethereum/Solana, **Safe** (multisig) y **Sablier** (vesting) son herramientas separadas y sufren límites de su arquitectura. En Cardano eUTxO, **Citax Vault** logra **4 innovaciones concretas** (100% implementables en 3 días):

### Innovación 1: Nómina & Pagos Batch Multi-Destinatario en 1 sola firma (Superpoder eUTxO)
* **Problema en EVM / multisigs clásicos:** Si una empresa quiere pagarle a **10 empleados** (o lanzar 5 sueldos en `Vesting` + 3 pagos directos + 2 hitos `milestone_escrow`), tiene que armar, firmar M-de-N y pagar gas de **10 transacciones separadas**.
* **Mejora en Citax Vault (verificado on-chain en `smart_wallet/checks.ak` y `protocol_fee_guard.ak`):**
  1. Previo a firmar, se configura la **plantilla/lote de destinatarios** (lista de empleados/proveedores, dirección, monto individual y tipo: pago directo, `Vesting` o `milestone_escrow`).
  2. El sistema calcula el **monto total del lote** + **1 único fee de protocolo** sobre el `net_outflow` agregado.
  3. Los socios M-de-N revisan el resumen y **firman UNA sola vez** el monto total.
  4. Una **única transacción atómica** gasta de la `Smart Wallet`, valida las reglas `withdraw-0` una sola vez, paga `protocol_fee_guard` una sola vez y ejecuta los 10 pagos/streams en paralelo (todo pasa o todo revierte). **Reduce >85% la fricción de firmas multisig.**

### Innovación 2: Presets Corporativos en 1 clic + Simulador Pre-Flight de Políticas
* **Problema en Web3:** Ningún fundador o contador entiende qué es un script `withdraw-0` ni por qué una transacción falló en Plutus.
* **Mejora en Citax Vault:**
  * **3 Presets listos para usar:**
    1. *Startup Treasury (2-de-3)* — M-de-N + fee cap + `protocol_fee_guard`.
    2. *Catalyst Milestone Vault* — M-de-N + nómina `Vesting` + `milestone_escrow` auditable.
    3. *Employee / AI Agent Card (1-de-1)* — Smart Account operativa con tope por tx, tope semanal, *cooldown* y lista blanca de destinatarios.
  * **Simulador Pre-Flight en el Frontend:** antes de abrir la wallet para firmar, evalúa en el cliente cada regla `withdraw-0` activa y muestra un semáforo claro (✅ dentro del tope por tx / ❌ excede el tope semanal en 40 ADA / desglose exacto del fee).

### Innovación 3: Tarjetas de Presupuesto para Agentes de IA (*Agentic Smart Accounts*)
* **Problema real en 2026:** Cada vez más empresas corren agentes de IA o bots (como los bots de Citax o microservicios autónomos) que necesitan pagar APIs o servicios on-chain, pero nadie se anima a darles una wallet porque un bug, un *loop* infinito o un *prompt injection* vaciaría toda la caja.
* **Mejora en Citax Vault (Jerarquía Dominio 3 → Dominio 4):**
  * La **Main Treasury (M-de-N)** fondea y controla una **AI Agent Smart Account (1-de-1)** donde el `member` es la clave del agente IA y el `admin` es la empresa.
  * El agente opera autónomamente **enjaulado por 5 reglas on-chain inviolables**: tope por tx (`lovelace_spending_limit`), presupuesto diario/semanal (`lovelace_spending_period_limit`), *cooldown* anti-loop (`spending_window`), lista blanca de proveedores (`full_recipient_allow_list`) y tope de fee + kill switch global (`fee_cap` + `protocol_fee_guard`).
  * **Demo en vivo ("Agent Sandbox"):** desde el frontend se puede disparar un gasto simulado/real del agente hacia un proveedor aprobado dentro del tope (✅ aprobado on-chain) vs. un intento malicioso o excedido (❌ bloqueado por Plutus + explicado en el Pre-Flight Simulator).

### Innovación 4: Portal Público de Transparencia (*Proof-of-Treasury* para Catalyst y DAOs)
* **Problema real en Cardano:** Cientos de equipos financiados por **Project Catalyst** y DAOs deben rendir cuentas a la comunidad sobre en qué gastan los fondos, y hoy lo hacen con planillas de Excel.
* **Mejora en Citax Vault:** Cada bóveda genera automáticamente una URL pública de solo lectura (`/audit/:vaultId`) que consulta `preprod` en vivo y muestra: saldo real, reglas/límites de gasto activos, streams de sueldos en curso, hitos en escrow (con su `milestone_hash`) e historial con links a Cardanoscan. **Auditoría en tiempo real sin confianza ciega.**

### Innovación 5: Autorización Enchufable (`Credential`) + *Escape Hatch* anti-bloqueo + PWA con Push
* Siguiendo el estándar `ARCHITECTURE.md` de `ContractsLibrary`, `milestone_escrow` modela `payer` y `arbiter` como **`Credential`** (no solo `VerificationKeyHash`). Así, tanto una wallet común como una `Smart Wallet` o una `DAO` pueden gobernar escrows sin reescribir código.
* Aunque `pause_protocol` esté en `True` (emergencia), `milestone_escrow.Refund` **sigue funcionando tras `deadline`** para que el admin nunca pueda secuestrar fondos de usuarios.
* Notificaciones Web Push vía PWA (`api-rust` `/push/subscribe` + Service Worker) para avisar a los co-firmantes cuando hay una propuesta multisig esperando aprobación.

---

## 2. Análisis Paso a Paso por Día (Riesgos, Fallos Típicos y Solución Óptima)

---

### DÍA 1 — Jueves 10 Dic (Entorno + Kickoff Form + Validadores On-Chain)

#### Paso 1.1 — Trámites obligatorios de hoy (NO negociable)
* **Acción:** Verificar que cada integrante esté registrado en **Luma** y en **Discord**, y enviar el **Kickoff Form** antes de las **20:59 ART (23:59 UTC)** con la URL del repo público (`https://github.com/Niquinhoo/DevExHackathonCitax`).
* **Fallo crítico evitado:** Sin Kickoff Form, el bot de monitoreo no sigue el repo y quedamos descalificados.

#### Paso 1.2 — Entorno de compilación sin fricción en Windows/WSL
* **Riesgo detectado:** `devnet/scripts/devnet-test.sh` es Bash y `Justfile` usa comandos POSIX (`rm -f`, `&&`). Correr `just` en PowerShell nativo suele romper scripts. Además, `aiken` y `just` todavía no están instalados en esta máquina.
* **Solución óptima:**
  1. Instalar `aiken v1.1.24` (vía `aikup`) y `just` en **WSL** (donde ya tenemos Docker conectado en `/mnt/d/Program Files/Docker/...`), y Node `>=22` en WSL (o usar Git Bash + binarios Windows).
  2. Ejecutar `npx cardano-init doctor` para confirmar 100% de las dependencias.
  3. Correr `just build` y `just test` sobre el código actual **antes** de modificar nada, para verificar que el toolchain funciona de punta a punta.

#### Paso 1.3 — Verificación de APIs internas de `contracts-library-aiken v0.2.0`
* **Riesgo detectado:** Inventar nombres de módulos o tipos de `contracts-library-aiken v0.2.0` genera errores de compilación evitables.
* **Solución óptima:** Apenas `aiken build` descargue `on-chain/build/packages/input-output-hk-contracts-library-aiken/`, leer directamente:
  * `contracts_library/settings/utils.ak`
  * `contracts_library/authorization.ak`
  * `contracts_library/withdraw_zero.ak`
  * `contracts_library/smart_wallet/withdrawal_scripts/lovelace_spending_limit.ak` (como plantilla exacta de cómo una regla `withdraw-0` valida `publish` y `withdraw`).

#### Paso 1.4 — Implementación On-Chain (`on-chain/`) + 16 Tests de Seguridad
1. **`on-chain/lib/protocol_settings.ak`:**
   * Tipo `ProtocolSettings { pause_protocol, fee_bps, min_fee_lovelace, fee_collector }`.
   * Helper `read_protocol_settings(tx, policy, token_name)` que autentica el reference input por su NFT parametrizado y exige `0 <= fee_bps <= 500` y `min_fee_lovelace >= 0`.
   * Helper `compute_fee(amount, settings)` y `has_finite_lower_bound_ge(range, target_ms)`.
2. **`on-chain/validators/protocol_fee_guard.ak`:**
   * Parámetros: `wallet_policy`, `wallet_token_name`, `settings_policy`, `settings_token_name`.
   * `withdraw`: exige `!pause_protocol`, calcula `net_outflow` entre input y continuation output del Smart Wallet (identificados por NFT), y si `fee_bps > 0 && net_outflow > 0` exige un output a `fee_collector` con `lovelace >= expected_fee` y `InlineDatum(FeeTag { wallet_policy, wallet_token_name })`.
   * `publish` (CIP-69): valida `RegisterCredential` (solo en `Mint` o `UpdatePermissions` agregando `own_hash`) y `UnregisterCredential` (solo en `Close` o `UpdatePermissions` removiendo `own_hash` — **imposible desregistrar durante un `Spend`**).
3. **`on-chain/validators/milestone_escrow.ak`:**
   * Parámetros: `settings_policy`, `settings_token_name`.
   * Datum `EscrowDatum { payer: Credential, payee: Address, arbiter: Credential, amount_lovelace, deadline, milestone_hash }`.
   * `Approve`: exige `!pause_protocol`, autorización de `payer` o `arbiter` (vía `contracts_library/authorization`), output al `payee` (`>= amount - fee`) con `InlineDatum(EscrowPayoutTag { escrow_ref: own_ref })` y output a `fee_collector` (`>= fee`) con el mismo `EscrowPayoutTag`.
   * `Refund`: exige autorización de `payer` y `lower_bound >= deadline`. **Ignora `pause_protocol`** (escape hatch).
4. **Tests obligatorios en Aiken (mínimo 16 tests reales, mitad `fail`):**
   * `protocol_fee_guard` (8 tests):
     1. `pass_spend_with_exact_fee`
     2. `pass_spend_zero_fee_bps`
     3. `fail_spend_when_paused` (`fail`)
     4. `fail_spend_underpaid_fee` (`fail`)
     5. `fail_spend_double_satisfaction_wrong_tag` (`fail`)
     6. `fail_spend_fake_settings_nft` (`fail`)
     7. `pass_publish_register_on_mint` / `pass_publish_unregister_on_close`
     8. `fail_publish_unregister_during_spend` (`fail`)
   * `milestone_escrow` (8 tests):
     9. `pass_approve_by_payer`
     10. `pass_approve_by_arbiter`
     11. `fail_approve_by_stranger` (`fail`)
     12. `fail_approve_when_paused` (`fail`)
     13. `fail_approve_double_satisfaction_wrong_ref` (`fail`)
     14. `fail_approve_underpaid_fee` (`fail`)
     15. `pass_refund_after_deadline_even_when_paused`
     16. `fail_refund_before_deadline_using_upper_bound` (`fail`)
5. **Limpieza:** Eliminar `on-chain/validators/giftcard.ak` y `spec/giftcard.md` una vez que `protocol_fee_guard` y `milestone_escrow` compilen y pasen todos sus tests.

* **Gate de cierre Día 1 — ✅ COMPLETADO Y VERIFICADO (10/12):**
  * Kickoff Form enviado y todos los integrantes registrados en Luma y Discord.
  * `aiken v1.1.24+bacbeb3` y `just 1.40.0` instalados y verificados en WSL.
  * `contracts-library-aiken v0.2.0` compilado y verificado usando `reference_publish`, `reference_withdraw`, `sum_at_credential` e `is_authorized`.
  * `protocol_settings.ak`, `protocol_fee_guard.ak` (12 tests) y `milestone_escrow.ak` (10 tests) implementados; `giftcard.ak` eliminado.
  * `just build-on-chain && just test-on-chain`: **22/22 tests en verde, 0 errores, 0 warnings**, `blueprint/plutus.json` generado.

---

### DÍA 2 — Viernes 11 Dic (Off-Chain MeshJS v2 + Yaci DevKit E2E + `api-rust`)

#### Paso 2.1 — Capa Off-Chain (`off-chain/src/`) — Trampas evitadas
* **Trampa 1 — `min-ADA` en el output de fee:** Un output con `InlineDatum(FeeTag)` o `InlineDatum(EscrowPayoutTag)` requiere >1 ADA de `minUTxO`.
  * *Solución óptima:* Fijar `min_fee_lovelace = 1_500_000` (1.5 ADA) por defecto en `ProtocolSettings`.
* **Trampa 2 — Caché de UTxOs de `MeshWallet`:** Crear dos instancias de `Provider` provoca `Unknown transaction input` en txs consecutivas.
  * *Solución óptima:* Compartir SIEMPRE una sola instancia de `provider` entre `wallet` y `TxBuilder` (patrón ya presente en `node.ts`).
* **Trampa 3 — Reloj de slots en Yaci DevKit vs Preprod:** Usar `Date.now()` puede caer en el futuro respecto al último bloque minado.
  * *Solución óptima:* Usar siempre `chainTime(provider)` y `resolveNetwork(env, provider)` (con `customNetwork` en Yaci).
* **Trampa 4 — Reglas con estado (`spending_window`, `lovelace_spending_period_limit`):** Exigen `validUntil` finito (dar 30 min = `1_800_000 ms` en propuestas multisig para que firmen los socios sin que venza!) y avanzar exactamente el estado en el `WalletDatum` de continuación.
  * *Solución óptima:* Escribir funciones puras `advanceSpenderStates(datum, netOutflow, validUntil)` y cubrirlas con tests unitarios en Vitest!
* **Trampa 5 — Compatibilidad navegador (`front-react-vite`):**
  * *Solución óptima:* Mantener `off-chain/src/index.ts` 100% libre de `node:fs` / `dotenv` (todo lo de Node va en `src/node.ts`).

#### Paso 2.2 — Test End-to-End real en Yaci DevKit (`just test`)
El test de integración en `off-chain` + `devnet` debe probar el ciclo completo de negocio:
1. Lanzar `ProtocolSettings` (`fee_bps = 50`, `min_fee_lovelace = 1_500_000`).
2. Crear **Main Treasury (2-de-3)** con `lovelace_spending_limit` + nuestro `protocol_fee_guard`.
3. Depositar fondos en la tesorería.
4. Armar **tx atómica de Payroll**: gastar de la tesorería → firmar parcialmente con Wallet 1 (`partialSign = true`) → agregar firma de Wallet 2 (`partialSign = true`) → enviar → verificar que se creó el `Vesting` UTxO Y que `fee_collector` recibió el `FeeTag` output.
5. Avanzar tiempo / esperar y ejecutar `claim` desde la Wallet del empleado.
6. Crear y aprobar un `milestone_escrow` (y verificar que `Refund` antes del `deadline` falla).

#### Paso 2.3 — API Rust (`api-rust/`) — Coordinador Multisig + Transparencia
* **Riesgo detectado:** Race conditions si dos socios firman al mismo tiempo o si un socio manda un `tx_cbor` alterado.
* **Solución óptima:**
  * Estado en memoria protegido por `Arc<RwLock<AppState>>` + persistencia atómica a archivo JSON (`data/state.json`, escritura a `.tmp` + rename) para sobrevivir reinicios sin instalar PostgreSQL.
  * Al recibir `POST /proposals/:id/sign`: verificar que el estado sea `pending`, que `now < expires_at`, que `signer_key_hash` pertenezca a `members` de la bóveda y no haya firmado todavía, guardar el nuevo `tx_cbor` y promover a `ready` si `signed_by.len() >= threshold`.
  * Exponer `GET /audit/:vault_id` devolviendo toda la metadata pública de la bóveda para el Portal de Transparencia.

* **Gate de cierre Día 2 — ✅ BASE COMPLETADA (commit `bf7d6d4` en `main`) + Extensiones de Innovación pendientes:**
  * ✅ `off-chain/` completo (`protocol-settings`, `vault`, `payroll`, `escrow`, CLI, tests Vitest + E2E Yaci) mergeado por Nico (`60e3ceb`).
  * ✅ `api-rust/` completo (coordinador multisig + `/audit/:vault_id` + Web Push `/push/subscribe`) mergeado por Mati (`2db6756`, `bf7d6d4`).
  * ✅ `front-react-vite/` base PWA + 4 vistas + Pre-Flight Simulator + `/audit/:id` + `README.md` + `pitch/Pitch.md` mergeados por Mati (`b4d554a`, `700a984`, `bf7d6d4`).
  * 🔜 **Extensión Innovación 1 (Batch Multi-Destinatario en 1 firma):** agregar `buildBatchVaultSpendTx` y `buildBatchFundPayrollFromVaultTx` en `off-chain/src/vault.ts` (lista configurable de N empleados/montos → 1 sola firma M-de-N sobre el total → 1 único `FeeTag` output) + test unitario/E2E + UI de lote en `PayrollEscrow` / `Dashboard`.
  * 🔜 **Extensión Innovación 3 (Agentic Smart Account — AI Agent Card):** preset y flujo dedicado de **AI Agent Budget Card** (1-de-1 con `spendingLimit` + `periodLimit` + `window` + `allowList` + `feeCap`) + modo **Agent Sandbox** en `api-rust` / frontend para demostrar en vivo pagos aprobados vs. bloqueados on-chain.

---

### DÍA 3 — Sábado 12 Dic (Frontend React/Vite + Deploy en Cardano `preprod`)

#### Paso 3.1 — Primer smoke test del bundle en navegador (Hora 1 del Día 3)
* **Riesgo detectado:** `@meshsdk/core` en Vite 8 puede pedir polyfills de `Buffer` / `stream` / `wasm`.
* **Solución óptima:** Configurar `vite-plugin-node-polyfills` + `vite-plugin-wasm` (si aplica) y probar `npm run build` + conexión de wallet CIP-30 (`Lace` / `Eternl` en `preprod`) **antes** de diseñar todas las pantallas.
* Soportar los 3 proveedores pedidos por `Requisitos.md` desde `.env`:
  * `VITE_PROVIDER=blockfrost | demeter | koios`
  * `VITE_PROVIDER_KEY=...`
  * `VITE_CARDANO_NETWORK=preprod`
  * `VITE_API_URL=http://localhost:8080`

#### Paso 3.2 — Construcción de las 4 vistas + innovaciones UX
1. **Crear Bóveda (con los 3 Presets en 1 clic):** Startup 2-de-3 / Catalyst Milestone Vault / Employee-AI Smart Account 1-de-1.
2. **Dashboard + Simulador Pre-Flight:** Saldo en vivo, reglas activas, depósito y simulador de políticas antes de firmar.
3. **Bandeja de Aprobaciones Multisig (tipo Pull Requests):** Crear propuesta (gasto directo, nómina atómica multi-empleado o escrow) → Firmar (`1/2`) → Co-firmar (`2/2`) → Enviar a `preprod` + link a Cardanoscan.
4. **Nómina (`Vesting`), Escrows (`milestone_escrow`) y Portal Público `/audit/:id`:** Barra de progreso en tiempo real + botón "Retirar sueldo" + vista de transparencia auditable.

#### Paso 3.3 — Despliegue real en Cardano `preprod`
1. Crear 2–3 wallets descartables de `preprod`, fondearlas con tADA del faucet oficial y activar **colateral** en la wallet del navegador.
2. Configurar puerto **Blockfrost `cardano-preprod`** en Demeter (o key de Blockfrost `preprod`).
3. Ejecutar script de despliegue (`off-chain` CLI) en `preprod`:
   * Desplegar `ProtocolSettings` global.
   * Crear una **Main Treasury (2-de-3)** + **Operating Smart Account (1-de-1)** + 1 **Vesting stream** + 1 **Milestone Escrow** reales en `preprod`.
4. Anotar todas las **script addresses**, **policy IDs** y **tx hashes** en la tabla de `README.md`.

* **Gate de cierre Día 3:** Demo real funcionando de punta a punta en `preprod` desde el navegador con transacciones confirmadas en Preprod Cardanoscan.

---

### DÍA 4 — Domingo 13 Dic (Cierre: 15:00 ART / 18:00 UTC)

* **10:00 – 11:30 ART — Auditoría y Freeze de Features:**
  * Revisión contra la checklist de seguridad (`Guia-Tecnica-Herramientas.md` §3).
  * **Congelar nuevas features a las 11:30 ART** (cero cambios riesgosos cerca del cierre).
* **11:30 – 13:00 ART — Prueba desde cero (como la hará el jurado):**
  * `just clean` → `just build` → `just test` (todo verde, incluido Yaci DevKit).
  * `just frontend` con una copia limpia de `.env.example` + una API key externa.
  * Verificar que no quede ningún archivo de `giftcard` ni secretos commiteados (`git status` limpio).
* **13:00 – 14:00 ART — Documentación humana + Hosting:**
  * Pulir `README.md` (conciso, escaneable en 60 segundos, cero AI slop, cero instrucciones para revisores automáticos, equipo completo, tabla de `preprod`, lista clara de código preexistente vs nuevo).
  * Desplegar `front-react-vite` en **Vercel** (URL hosteada para el formulario final) y grabar un **video de respaldo de 90s** mostrando el flujo en `preprod`.
* **14:00 – 14:30 ART — Merge final y Entrega:**
  * Confirmar todo mergeado en `main`, tomar el **commit SHA** exacto y enviar el **Formulario Final** con 30 minutos de margen antes del fork automático de las **15:00 ART (18:00 UTC)**.

### DÍAS 5–6 — 14 y 15 Dic (Business Phase)
* Armar `pitch/Pitch.pdf` en **inglés** (enfoque VC: problema Catalyst/DAOs, superpoder eUTxO, demo en `preprod`, unit economics reales SaaS + 0.50% fee on-chain, seguridad anti-double-satisfaction y roadmap a mainnet).
