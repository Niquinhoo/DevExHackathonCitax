# Contexto Técnico: `ContractsLibrary` (v0.2.0) y `developers.cardano.org`

Documento de referencia técnica para trabajar en el proyecto de la **Cardano DevX Hackathon 2026** (stack: **Aiken** on-chain + **MeshJS v2** off-chain + **Yaci DevKit** devnet + `cardano-init`).

---

## 1. Stack, Versiones y Enlaces Principales

* **ContractsLibrary (monorepo):** https://github.com/input-output-hk/contracts-library
* **ContractsLibrary On-chain (Aiken):** https://github.com/input-output-hk/contracts-library-aiken
* **Portal de Desarrolladores:** https://developers.cardano.org/
* **Cardano Dev Skills (para agentes IA):** https://github.com/cardano-foundation/cardano-dev-skills
* **Versión actual de ContractsLibrary:** `0.2.0` (pre-audit preview, publicada en npm bajo dist-tag `@next`, licencia Apache-2.0).
* **Toolchain requerida:**
  * Aiken `v1.1.24` / Plutus `v3`
  * `aiken-lang/stdlib` `v4.0.0` (y `aiken-lang/fuzz` `v3.0.0`)
  * `@meshsdk/core` `^2.0.0` y `@meshsdk/core-cst` `^2.0.0`
  * Node.js `>=22` (ESM-only TypeScript)

---

## 2. `ContractsLibrary` (v0.2.0) — Arquitectura y Uso

### 2.1 Estructura del Repositorio Oficial
```text
contracts-library/
├── docs/
│   ├── ARCHITECTURE.md            # Reglas de composabilidad y autorización enchufable
│   ├── PRD.md                     # Catálogo completo y requisitos de producto
│   ├── vesting/                   # spec.md + usage.md
│   ├── settings/                  # spec.md + usage.md
│   ├── dao/                       # spec.md + usage.md
│   ├── smart-wallet/              # spec.md + usage.md
│   ├── event-triggered-assets/    # spec.md + usage.md
│   └── upgradeability/            # spec.md + usage.md
├── onchain/                       # Validadores Aiken de referencia + plutus.json (CIP-57)
├── offchain/
│   ├── meshjs/lib/                # Paquete npm @contracts-library/meshjs
│   ├── meshjs/e2e/                # Tests end-to-end
│   └── tx3/                       # Definiciones Tx3
├── formal/                        # Pruebas formales en Lean 4
└── justfile                       # Comandos unificados
```

### 2.2 Instalación

#### Off-chain (TypeScript / MeshJS v2)
El paquete `@contracts-library/meshjs` ya trae los validadores precompilados embebidos:
```bash
npm install @contracts-library/meshjs@next @meshsdk/core @meshsdk/core-cst
```
Para inspeccionar los script hashes incluidos en el paquete:
```bash
npm view @contracts-library/meshjs@next blueprint
```

#### On-chain (Aiken — `aiken.toml`)
Es obligatorio declarar también `aiken-lang/stdlib` directamente o `aiken build` falla:
```toml
compiler = "v1.1.24"
plutus = "v3"

[[dependencies]]
name = "aiken-lang/stdlib"
version = "v4.0.0"
source = "github"

[[dependencies]]
name = "input-output-hk/contracts-library-aiken"
version = "v0.2.0"
source = "github"
```
Ejemplo de import en Aiken:
```aiken
use contracts_library/vesting/linear
use contracts_library/vesting/types.{VestingDatum, VestingRedeemer}
```

### 2.3 Arquitectura Off-chain v0.2.0 (Cambios clave respecto a Mesh v1)

1. **API de MeshJS v2 (`TxBuilder` + `*Parts`):**
   * Ya **no** se usa `MeshTxBuilder` ni funciones `build<Action>Tx`.
   * Cada acción devuelve *partes* de transacción (`<action>Parts(params)`) que se pasan a `TxBuilder.build(...)`:
   ```ts
   const txBuilder = new TxBuilder({ network: "preprod", provider });
   const { tx } = await txBuilder.build(lockParts({ datum, networkId: 0 }), {
     payer: wallet,
   });
   const txHash = await wallet.submitTx(await wallet.signTx(tx));
   ```
   * `TxBuilder` resuelve automáticamente selección de inputs del `payer`, colateral, vuelto (*change*), evaluación de scripts y conversión de slots.

2. **Tiempos en milisegundos POSIX y Yaci DevKit:**
   * Todos los rangos de validez (`validFrom`, `validUntil`) se pasan en **milisegundos POSIX**.
   * En **Yaci DevKit** (o redes custom), hay que pasar `customNetwork(...)` con el reloj de slots de la devnet a `TxBuilder`.
   * Cuando un validador compara un límite de validez con un campo del datum (ej. `startTime` de una propuesta DAO o `start` de un depósito de bono), usar `slotStart(txBuilder, time)`.

3. **Redeemers auto-indexados:**
   * Los redeemers que necesitan índices de inputs/outputs/ref-inputs los calculan automáticamente sobre la transacción final (no hay que pasar `outputIndex` a mano).

4. **Autorización enchufable (*Pluggable Authorization*):**
   * Todos los contratos aceptan `Credential`:
     * `{ kind: "key", hash }` → la librería agrega la firma requerida (`guard.pubKey`).
     * `{ kind: "script", hash }` (multisig, DAO, smart wallet) → la librería cablea automáticamente una invocación **withdraw-0** usando `ScriptAuthorizer` (`{ scriptCbor?, reference?, scriptHash?, redeemer?, version?: "V3", manual?: boolean }`).

5. **Reglas de Composabilidad (`docs/ARCHITECTURE.md`):**
   * Los validadores **nunca** deben exigir un conteo exacto de inputs/outputs totales, valor total de la tx, ni conjunto exacto de firmantes, para que se puedan combinar múltiples contratos en una misma transacción.
   * Tres formas de usar la librería:
     * **Use:** usar los contratos tal cual pasando tus parámetros.
     * **Compose:** importar predicados de Aiken + combinar `*Parts` off-chain con tus propios contratos.
     * **Fork:** clonar y modificar si necesitás reglas custom.

---

## 3. Catálogo Completo de Contratos en `ContractsLibrary` (6 Módulos)

Todos se exportan desde la raíz de `@contracts-library/meshjs` (salvo el ejemplo de upgradeability en `@contracts-library/meshjs/examples/upgradeability`).

### 3.1 Linear Vesting (`vesting/`) — DeFi
* **Qué hace:** Bloquea un conjunto de activos (ADA y/o tokens nativos) para un beneficiario y los libera de forma lineal y continua entre `startTime` y `endTime`. Pasado `recoveryTime` (`> endTime`), el `locker` puede cancelar y recuperar lo no reclamado.
* **Datum (`VestingDatum`):**
  ```ts
  {
    beneficiary: Credential,
    locker: Credential,
    vesting: VestedAsset[], // { policyId: string, assetName: string, total: bigint } ("" para ADA)
    startTime: number,
    endTime: number,
    recoveryTime: number
  }
  ```
* **Acciones (`*Parts`):** `lockParts`, `claimParts`, `cancelParts`.
* **Helpers:** `vestingScript`, `vestingScriptAddress`, `vestedQuantity`, `requiredRemainder`, `assertValidBundle`, `sortVestingBundle`, `assertLockValue`, `vestingDatumToData`, `claimRedeemer`, `cancelRedeemer`.
* **Docs:** [spec.md](https://github.com/input-output-hk/contracts-library/blob/main/docs/vesting/spec.md) · [usage.md](https://github.com/input-output-hk/contracts-library/blob/main/docs/vesting/usage.md)

### 3.2 Settings (`settings/`) — Building Block *(ya incluido en nuestro proyecto `cardano-init`)*
* **Qué hace:** Mantiene un único UTxO identificado por un NFT *one-shot* con la configuración global de un protocolo (`current: Data`). Actualizaciones protegidas por **timelock en 2 pasos**: `launch` → `propose` (guarda `next` y `nextApply >= upper + applyDelay`) → `apply` (promueve `current = next`) → `close`. Otros validadores lo leen como **reference input** (sin gastarlo).
* **Params (`SettingsParams`):** `{ seedUtxo: TxInput, proposeAuth: Credential, applyAuth: Credential, applyDelay: number, settingsTokenName: string }`
* **Datum (`SettingsDatum`):** `{ current: Data, next: Data | null, nextApply: number | null }`
* **Acciones (`*Parts`):** `launchParts`, `proposeParts`, `applyParts`, `closeParts`.
* **Helpers:** `settingsScript`, `settingsTypedScript`, `settingsScriptAddress`, `proposalTiming`, `DEFAULT_PROPOSE_TTL_MS` (30s), `SETTINGS_TOKEN_NAME`, `settingsDatumToData`, `paramsToData`.
* **Docs:** [spec.md](https://github.com/input-output-hk/contracts-library/blob/main/docs/settings/spec.md) · [usage.md](https://github.com/input-output-hk/contracts-library/blob/main/docs/settings/usage.md)

### 3.3 DAO (`dao/`) — Gobernanza
* **Qué hace:** Gobernanza ponderada por tokens mediante 3 validadores coordinados por NFTs (`dao.stake`, `dao.proposal`, `dao.vote`) que leen `DaoSettings` desde un UTxO de **Settings** como reference input.
* **Ciclo de vida:** `Draft` (cosign / aceptar o rechazar) → `Voting` (votación bloqueando stake) → `Tally` (recuento) → ejecución del script de efecto ganador (incluye `pollEffectScript`).
* **Datums principales:**
  * `StakePositionDatum`: `{ owner: Credential, delegatee: Credential | null, locks: Lock[] }` (`Lock = { proposalId, unlockTime, stake }`)
  * `ProposalDatum`: `{ thresholds, timingConfig, startTime, status, results }`
  * `DaoSettings` (en Settings): `{ thresholds, timings, stakeValidator, proposalValidator, ... }`
* **Acciones (`*Parts`):**
  * Stake: `createStakePositionParts`, `depositParts`, `withdrawParts`, `delegateParts`, `closePositionParts`
  * Proposal: `createProposalParts`, `cosignProposalParts`, `acceptDraftParts`, `rejectDraftParts`, `endVotingStageParts`, `tallyParts`, `endProposalParts`
  * Vote: `voteParts`
* **Docs:** [spec.md](https://github.com/input-output-hk/contracts-library/blob/main/docs/dao/spec.md) · [usage.md](https://github.com/input-output-hk/contracts-library/blob/main/docs/dao/usage.md)

### 3.4 Smart Wallet (`smart_wallet/`) — Building Block / Tesorería / Multisig
* **Qué hace:** Multivalidador (NFT one-shot + validador spend) que exige un piso base de firmas **M-de-N** (`WalletConfig { members, threshold }` leído desde **Settings**) MÁS reglas enchufables ejecutadas vía **withdraw-0** (`spenders` en cada gasto, `depositors` en cada depósito).
* **Params (`WalletParams`):** `{ seedUtxo, settingsPolicy, settingsTokenName, walletTokenName, admin }`
* **Datum (`WalletDatum`):** `{ spenders: DelegatedScript[], depositors: DelegatedScript[] }` (`DelegatedScript = { scriptHash, data }`)
* **Acciones (`*Parts`):** `walletMintParts`, `walletDepositParts`, `walletSpendParts`, `walletUpdatePermissionsParts`, `walletCloseParts`.
* **13 Reglas withdraw-0 incluidas de fábrica:**
  1. `lovelaceSpendingLimitScript` — tope de lovelace por transacción.
  2. `spendingWindowScript` — tiempo de enfriamiento (*cooldown*) entre gastos (`{ lastUpper }`).
  3. `lovelaceSpendingPeriodLimitScript` — límite acumulado por período móvil (`{ period, accSpend }`).
  4. `fullRecipientAllowListScript` / 5. `fullRecipientDenyListScript` — lista blanca/negra de direcciones completas.
  6. `paymentStakingAllowListScript` / 7. `paymentStakingDenyListScript` — lista blanca/negra por credencial de pago/staking.
  8. `assetAllowListScript` / 9. `assetDenyListScript` — activos permitidos/prohibidos al gastar.
  10. `assetDepositAllowListScript` / 11. `assetDepositDenyListScript` — activos permitidos/prohibidos al depositar.
  12. `feeCapScript` — tope máximo de fee.
  13. `recipientDatumCheckScript` — validación del datum del destinatario.
* **Helpers withdraw-0:** `registerWithdrawalScript`, `invokeWithdrawalScript`, `deregisterWithdrawalScript`, `withdrawalScriptAddress`.
* **Docs:** [spec.md](https://github.com/input-output-hk/contracts-library/blob/main/docs/smart-wallet/spec.md) · [usage.md](https://github.com/input-output-hk/contracts-library/blob/main/docs/smart-wallet/usage.md)

### 3.5 Event-Triggered Assets / CIP-113 (`event_triggered/` + `cip113/`) — Tokens Programables
* **Qué hace:** Implementación de token programable **CIP-113** modelado como un bono tokenizado / activo disparado por eventos. Depositar capital en una `vault` acuña un certificado paso `0` (`CertificateDatum { start, commit, cnt_policy }`). El certificado avanza de paso `0..N` reclamando cupones (`cNt`, cuyo nombre de asset es el monto en lovelace) y canjeándolos en la vault (burn-to-pay); en el paso `N` cobra el principal y se retira.
* **6 Validadores:** `issuance`, `transfer` (monótono por nombre), `third_party` (disparo opcional por emisor), `vault`, `coupon_policy`, `vault_nft_policy`.
* **Acciones principales (`*Parts`):** `createVaultParts`, `bondDepositParts`, `claimOwnerParts`, `redeemParts`.
* **Docs:** [spec.md](https://github.com/input-output-hk/contracts-library/blob/main/docs/event-triggered-assets/spec.md) · [usage.md](https://github.com/input-output-hk/contracts-library/blob/main/docs/event-triggered-assets/usage.md)

### 3.6 Upgradeability (`upgradeability/`) — Building Block
* **Qué hace:** Guarda un `Registry` (`Map<validatorHash, delegateHash>`) dentro de un UTxO de **Settings** (con timelock `Propose`/`Apply`) para actualizar lógica de contratos de forma controlada.
  * **Patrón Forced (beacon indirection):** forwarder liviano delega todo al script registrado.
  * **Patrón Opt-in (migration):** validador nativo delega solo el camino `Upgrade` a un script de migración.
* **Acciones y helpers:** `registryProposeParts`, `registryApplyParts`, `readRegistry`, `registeredDelegate`, `delegateInvocationParts`, `registryFromUtxo`, `registryToData`, `opaqueRedeemer`.
* **Docs:** [spec.md](https://github.com/input-output-hk/contracts-library/blob/main/docs/upgradeability/spec.md) · [usage.md](https://github.com/input-output-hk/contracts-library/blob/main/docs/upgradeability/usage.md)

---

## 4. `developers.cardano.org` — Guía Técnica de Referencia

### 4.1 Mapa de Secciones Clave del Portal
* **Onboarding / Start Here:** https://developers.cardano.org/docs/developers/onboarding/introduction/overview/
* **Get Started (`cardano-init`):** https://developers.cardano.org/docs/developers/onboarding/get-started/overview/
* **Currículum Completo (7 módulos):** https://developers.cardano.org/docs/developers/
* **Directorio de Contratos (46 contratos, 5 colecciones):** https://developers.cardano.org/contracts/
* **Templates de Apps:** https://developers.cardano.org/templates/
* **Herramientas por SDK/Lenguaje:** https://developers.cardano.org/tools/
* **Tokens Programables (CIP-113):** https://developers.cardano.org/programmable-tokens/
* **AI-Assisted Development (Cardano Dev Skills):** https://developers.cardano.org/docs/developers/curriculum/start-building/ai-assisted-development/

### 4.2 Modelo Mental de Cardano (eUTxO) — Lo indispensable
1. **Un validador es una función pura Sí/No:** No "ejecuta" cambios de estado ni envía dinero; solo **aprueba o rechaza** una transacción ya armada por el código off-chain.
2. **Bloquear fondos (locking) NO ejecuta el validador:** Cualquiera puede enviar un UTxO a la dirección de tu script con cualquier datum basura. El validador recién corre cuando alguien intenta **gastar** ese UTxO. *(Siempre validá o protegé con un NFT de autenticidad los UTxOs de estado).*
3. **Tiempo en Cardano:** No existe `now()` on-chain. Toda transacción lleva un rango de validez (`validFrom`..`validUntil` en slots/POSIX).
   * Para comprobar "ya pasó la fecha T" → chequeá `lower_bound >= T`.
   * Para comprobar "todavía no pasó la fecha T" → chequeá `upper_bound <= T`.
   * *(Invertir el extremo del rango es una vulnerabilidad clásica).*
4. **Parámetros de compilación:** Aplicar parámetros a un validador cambia su **script hash** (y por lo tanto su dirección y Policy ID).
5. **Reference Inputs y Reference Scripts:**
   * **Reference Input:** permite leer el datum de un UTxO (como `Settings`) **sin gastarlo**, evitando cuellos de botella de concurrencia.
   * **Reference Script:** publicás el script una vez en un UTxO y luego todas las transacciones lo referencian sin pagar su tamaño cada vez.
6. **Multi-purpose validators & One-Shot NFTs:** Un mismo script hash puede tener handler `mint` + `spend` (ej. acuñar un NFT único consumiendo un `seedUtxo` específico para garantizar unicidad).

### 4.3 Flujo de Desarrollo y Testing (`cardano-init` + Yaci DevKit)
```bash
just build                    # compila Aiken -> genera blueprint/plutus.json + compila off-chain
just test                     # corre tests unitarios on-chain + off-chain
just -f devnet/Justfile dev   # levanta devnet local con Yaci DevKit y llena .env
just test-integration         # levanta devnet, corre test end-to-end y apaga devnet
```
* **Testing en Aiken:**
  * Usar `transaction.placeholder` para tests unitarios rápidos.
  * **Escribir siempre tests de rechazo (`fail`)**, no solo el camino feliz.
  * Usar *property-based testing* (`aiken-lang/fuzz`) para invariantes de seguridad.

### 4.4 Seguridad: Vulnerabilidades Típicas de Cardano a Evitar
El track avanzado de `developers.cardano.org` lista los ataques más frecuentes que los jueces revisan:
* **Double Satisfaction:** Dos UTxOs de script validan que "exista un output pagando X a Alice", y un atacante satisface ambos con un solo pago de X. *(Solución: etiquetar outputs con el `OutputReference` del input consumido o usar un validador a nivel de transacción).*
* **Extremo equivocado del rango de validez:** Usar `upper_bound` cuando había que exigir `lower_bound` (o viceversa).
* **Inyección de datum arbitrario:** Como bloquear no ejecuta el validador, no asumir que todo UTxO en la dirección del script es legítimo; autenticar con NFT de estado (*state token*).
* **Ataques de límites de transacción / Dust / UTxO bloat:** Exceder tamaño de tx, CPU o memoria acumulando demasiados tokens/UTxOs en un estado compartido.
* **Robo de recompensas (*Reward stealing*):** No validar la credencial de staking al crear outputs que continúan el estado del contrato.

### 4.5 Patrones de Diseño Avanzados
* **Validación a nivel de transacción (`withdraw-0`):** Mover la lógica pesada a un validador `withdraw` (retiro de 0 lovelace) y hacer que el `spend` solo verifique que ese withdrawal esté presente → evita validar $O(N)$ veces cuando se gastan muchos UTxOs.
* **UTxO Indexers / Batch Indexers:** Pasar índices de input→output en el redeemer para evitar búsquedas $O(N^2)$ on-chain.
* **Normalización de rangos de validez:** Asegurar intervalos acotados y consistentes.
* **Validadores Merkelizados:** Dividir lógica grande en workers de withdrawal si se acerca a los límites de ejecución.

### 4.6 Paso a Preprod y Producción (Clave para la Hackatón)
* **Preprod es el ensayo final:** Tiene los mismos parámetros de protocolo que Mainnet.
* **Proveedores:** Empezar con proveedores hosteados (**Demeter** / Blockfrost / Koios).
* **Seguridad de API keys:** En el frontend de producción, mantener las API keys en un backend/serverless (y en el repo entregar `.env.example` para que el jurado ponga su propia key de Demeter/preprod).
* **Wallet en el Frontend:** Integración **CIP-30** (Lace, Eternl, etc.) en red `preprod` + recordar al usuario configurar **colateral** en su wallet.
* **Documentación de despliegue:** Registrar siempre en el `README.md` los **script addresses**, **policy IDs**, y tx hashes de despliegue / reference scripts en `preprod`.
* **Inmutabilidad:** En Cardano el hash del script ES su dirección; una vez desplegado no se puede "editar", por eso conviene usar `Settings` (para parámetros dinámicos) o `Upgradeability` si el protocolo necesita evolucionar.
