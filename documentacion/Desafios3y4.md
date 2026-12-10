# Desafíos 3 y 4: qué vamos a construir

Fuentes: el análisis de dominios del reporte de Alpha Growth (dominio 3 y 4), el speech de kickoff del CEO de alwaystrue y el código real de `contracts-library` (paquete Aiken en `on-chain/build/packages/`, paquete `@contracts-library/meshjs@0.2.0`). Todo lo que dice "verificado" se comprobó leyendo ese código el 10/12.

---

## 1. Qué pide el jurado (del speech)

- **Construir un negocio, no una demo.** Gana quien tenga clientes posibles y un modelo de ingresos creíble. Recomiendan **adaptar a Cardano algo que ya funciona en otro ecosistema**, en vez de inventar una categoría nueva. Safe + Sablier encaja justo en eso.
- **Completitud pesa mucho.** Quieren conectar una wallet en el front y que todo funcione contra preprod. Una idea grande a medio hacer pierde puntos.
- **Seguridad:** el equipo de alwaystrue va a intentar robar fondos de nuestros contratos. Si dos proyectos empatan en lo demás, gana el que no tiene agujeros.
- **Tests:** van a mirar la calidad de los tests, no solo que existan.
- **README para humanos:** corto y legible. Nada de ensayos de 15 páginas.
- **Repo congelado** el 13/12 a las 18:00 UTC: se hace un fork automático. Todo tiene que estar mergeado en `main` antes.
- Desplegar en mainnet suma un poco, pero no es necesario.

## 2. Los dos dominios en una línea

| | Dominio 3: Treasury & Payroll | Dominio 4: Business Smart Accounts |
|---|---|---|
| Problema | Equipos de Catalyst, DAOs y startups manejan fondos con una sola clave o con multisigs sin límites, y pagan sueldos a mano | Las wallets son "todo o nada": si le das acceso a un empleado o a un bot, puede vaciar la cuenta |
| Producto | Tesorería multisig con políticas de gasto + sueldos en streams de vesting | Cuenta con presupuesto delegado: máximo X ADA por día, solo a direcciones aprobadas, con tope de fee |
| Módulos | Smart Wallet + Vesting + Settings | Smart Wallet + Settings |
| Score Cardano | 43.8 (hay más hueco en el mercado) | 50.0 |
| Riesgo | La UX de firmas parciales M-de-N | Puede sentirse un producto chico |

**Recomendación: hacer un solo producto que sea el dominio 3 construido sobre el núcleo del dominio 4.** El dominio 4 (una smart wallet con reglas) es una parte del dominio 3. Primero terminamos ese núcleo, que es lo más seguro. Arriba ponemos nómina con vesting y fee de protocolo, que es lo que nos diferencia y lo que hace creíble el negocio. Si el tiempo no alcanza, cortamos la capa de nómina y nos queda un dominio 4 completo para entregar.

## 3. Qué trae contracts-library (verificado)

### Smart Wallet

- Fondos protegidos por **M-de-N firmas** (`WalletConfig { members, threshold }`). Esa configuración vive en un UTxO de Settings, así que se puede cambiar sin redeployar.
- Cada UTxO de la wallet lleva una lista de **reglas withdraw-0** (`spenders`) que tienen que aprobar cada gasto, y otra (`depositors`) que tienen que aprobar cada depósito.
- Acciones: `Mint` (crear la wallet, con un NFT), `Spend`, `Deposit`, `UpdatePermissions`, `Close`.
- **Son 13 reglas listas, y ya vienen compiladas en el paquete npm:**

| Regla | Qué limita | Estado |
|---|---|---|
| `lovelace_spending_limit` | Máximo de ADA que puede salir en una transacción | sin estado |
| `lovelace_spending_period_limit` | Máximo de ADA por período (ej. 100 ADA por día) | **guarda estado** |
| `spending_window` | Un gasto cada N milisegundos (cooldown) | **guarda estado** |
| `full_recipient_allow_list` / `_deny_list` | Lista blanca o negra de direcciones completas de destino | sin estado |
| `payment_staking_allow_list` / `_deny_list` | Lista blanca o negra por credencial de pago o de staking | sin estado |
| `asset_allow_list` / `asset_deny_list` | Qué tokens pueden salir | sin estado |
| `asset_deposit_allow_list` / `_deny_list` | Qué tokens pueden entrar | sin estado |
| `fee_cap` | Tope al fee de la transacción, para que no se pueda quemar ADA con fees | sin estado |
| `recipient_datum_check` | Exige un datum válido al pagarle a otro script | sin estado |

- Off-chain (MeshJS) trae builders que se pueden combinar: `walletMintParts`, `walletSpendParts`, `walletDepositParts`, `walletUpdatePermissionsParts`, `walletCloseParts`, y `registerWithdrawalScript` / `invokeWithdrawalScript` para las reglas.

### Vesting lineal

- `VestingDatum { beneficiary, locker, vesting, start_time, end_time, recovery_time }`. El beneficiario cobra lo que ya devengó (`Claim`). Pasado `recovery_time`, el que bloqueó los fondos recupera lo que quedó (`Cancel`).
- `beneficiary` y `locker` son de tipo `Credential`: pueden ser una clave **o un script**. Por eso un stream de sueldo se puede atar a la tesorería.
- Off-chain: `lockParts`, `claimParts`, `cancelParts`, `vestedQuantity`.

### Settings

- Ya está integrado en el repo (pausa del protocolo con `just pause` / `just unpause`). Lo vamos a reutilizar para la **pausa de emergencia** y para guardar **parámetros del protocolo** como el % de fee y la dirección del tesoro.

### Helpers

- `withdraw_zero.ak` (registro de credenciales) y `authorization.ak` (que una acción la autorice una clave o un script).

## 4. Lo que escribimos nosotros (lo que se evalúa)

Las bases dicen que solo se evalúa lo nuevo, así que acá está el puntaje de "ejecución técnica" y de "seguridad". Propuesta:

### Obligatorio: dos reglas withdraw-0 propias en Aiken

1. **`protocol_fee`**: cada gasto de la tesorería que cree un stream de nómina tiene que mandar X bps al tesoro del protocolo. El % y la dirección se leen del UTxO de Settings como reference input. Así **el modelo de negocio queda garantizado on-chain**, y es un uso real de Settings, no un uso decorativo.
2. **`payroll_stream_guard`**: los fondos que salen hacia el script de vesting tienen que llevar un datum válido: `locker` igual a la tesorería (para poder recuperar los fondos), duración mínima, `recovery_time > end_time` y beneficiario dentro de la lista de empleados. Esto evita que los firmantes creen un "stream" que en realidad sea un pago inmediato a cualquier dirección.

Cada regla lleva tests unitarios y property tests (el paquete de la librería usa ese mismo estilo con `*.test.ak`), con casos de ataque: doble satisfacción, datum malicioso, fee faltante, Settings falso.

### Opcional, si sobra tiempo

- **Escrow por hitos** (un validador nuevo): pagos que se liberan con la firma de un aprobador.
- **Presupuesto por departamento**: varias wallets hijas, cada una con su `lovelace_spending_period_limit`, fondeadas desde la tesorería madre. Esto sale con lo que ya existe, sin Aiken nuevo.

### Reemplazar el gift card

`AGENTS.md` pide reemplazar el ejemplo, no sumarle cosas alrededor. Hay que sacar `giftcard.ak`, sus tests y `spec/giftcard.md`, y escribir `spec/treasury.md` con los actores, las transacciones y las invariantes.

## 5. Arquitectura y quién hace qué

```
front-react-vite ──CIP-30 (firma parcial)──► wallet del socio
      │
      ▼
api-rust  (cola de propuestas: guarda el CBOR de la tx y las firmas hasta llegar a M)
      │
      ▼
off-chain (MeshJS + @contracts-library/meshjs) ──► preprod
      ▲
on-chain (Aiken: protocol_fee, payroll_stream_guard) ──► blueprint/plutus.json
```

- **api-rust:** hoy solo tiene `/health`. Hay que agregar `POST /proposals` (CBOR sin firmar), `POST /proposals/:id/signatures` (firma de un socio), `GET /proposals?wallet=` y el envío cuando se llega a M firmas. Rust **no** arma transacciones: solo guarda y junta firmas.
- **front:** crear tesorería → configurar reglas → proponer un gasto → que firme el otro socio → crear un stream → cobrar como empleado.
- **off-chain:** builders de nuestras reglas y orquestación de las partes de la librería. Test e2e en devnet del flujo completo (`just test`).

## 6. Riesgos técnicos que hay que resolver el día 1

1. ~~**Versiones desalineadas.**~~ Resuelto el 10/12: `contracts-library-aiken` pasó a v0.2.0, igual que `@contracts-library/meshjs`. `just build` y `just test` pasan, incluido el e2e real en devnet (`yaci-devkit` 0.12.0 viene en la imagen de `.devcontainer/`). El e2e del gift card tarda unos 6 minutos: hay que tenerlo en cuenta cuando sumemos los tests de tesorería.
2. **Las reglas withdraw-0 necesitan registrar su credencial de stake** (depósito de ~2 ADA cada una, aprobado por su handler `publish`). Como las reglas son parametrizadas, cada parámetro genera un hash de script distinto, y entonces cada tesorería registra sus propias instancias. Esto suma una transacción de setup y hay que mostrarlo bien en la UX.
3. **¿La tesorería puede ser `locker` de un vesting?** `authorization.ak` acepta un script si ese script corre como withdraw-0 en la misma transacción. Hay que verificar si el validador de smart wallet expone un handler `withdraw` que sirva como autorizador. Si no, el `locker` pasa a ser una clave del admin o un multisig nativo, y lo documentamos.
4. **Firma parcial con CIP-30:** `signTx(cbor, partialSign = true)` en cada wallet, y alguien combina los witnesses. Hay que probarlo temprano con Lace o Eternl en preprod, porque es la parte más visible de la demo.
5. **Contención:** la tesorería es un solo UTxO con estado (`period_limit`, `spending_window`), así que dos propuestas al mismo tiempo chocan. La API tiene que mandarlas de a una. Lo mencionamos en el pitch como límite conocido.
6. **Librería sin auditar (pre-release):** lo decimos en el README y en el pitch. Hay que incluirlo en el costo de llegar a mainnet.

## 7. Demo (lo que tiene que andar sí o sí en preprod)

1. Crear una tesorería 2-de-3 con un límite de 500 ADA por día, una lista blanca y `fee_cap`.
2. El socio A propone un pago de sueldo y el socio B firma desde otra wallet.
3. Se crea un stream de vesting a 30 días; el fee del protocolo se ve en el explorer.
4. El empleado cobra la parte devengada.
5. Intento de ataque en vivo: un pago por encima del límite o a una dirección fuera de la lista. La transacción es rechazada.
6. Pausa de emergencia con Settings: todo queda congelado.

## 8. Cómo se lleva a cada criterio del jurado

| Criterio | Qué mostramos |
|---|---|
| Ejecución técnica | Dos reglas Aiken propias que se integran al framework withdraw-0 + coordinador de firmas en Rust + e2e en devnet |
| Innovación y aplicabilidad | Safe + Sablier no existe integrado en Cardano; los clientes ya existen (equipos financiados por Catalyst, DAOs) |
| Completitud | La demo del punto 7 completa en preprod, con `just frontend` |
| Seguridad | Tests de ataque, `fee_cap`, `hidden_outflow`, la guardia del stream, pausa con Settings |
| Herramientas | `cardano-init` + **tres módulos** de contracts-library (Smart Wallet, Vesting, Settings) usados por composición, más reglas propias construidas con sus helpers |

## 9. Modelo de negocio (para el pitch)

- **Quién paga:** equipos financiados por Catalyst, DAOs, protocolos DeFi y empresas Web3 en Cardano.
- **Ingresos:** SaaS (gratis con 1 tesorería y reglas básicas; Pro de USD 49 a 199 por mes con reglas avanzadas y varios equipos) + **fee on-chain del 0.25 al 0.5 % por stream de nómina**, que lo cobra la regla `protocol_fee`.
- **Sin TVL inicial ni custodia:** es software non-custodial; los fondos nunca pasan por nosotros.
- **A completar con datos reales antes del pitch:** cuántos proyectos financia Catalyst por fondo, el volumen de pagos mensual estimado, y escenarios conservador y optimista. Los números se buscan; no se inventan.

## 10. Decisiones abiertas para el equipo

- [ ] Confirmar el producto combinado (dominio 3 sobre el núcleo del dominio 4) o quedarnos solo con el 4.
- [ ] Las dos reglas propias: ¿`protocol_fee` + `payroll_stream_guard`, o cambiamos alguna?
- [ ] Dónde se combinan las firmas: en la API (Rust) o en el front del último firmante.
- [ ] Repartir las tareas: on-chain, off-chain/e2e, api-rust, front, pitch.
