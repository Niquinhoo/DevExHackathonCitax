# api-rust

Coordinador multisig M-de-N, índice liviano de nóminas/escrows, portal público de transparencia y registro de suscripciones Web Push para **Citax Vault**, escrito en Rust (Axum + Tokio) con persistencia atómica en JSON (`data/state.json`, sin base de datos externa).

## Uso

```bash
cp .env.example .env
cargo run
```

Desde la raíz del repo: `just api`.  
Tests de integración del router: `cargo test --manifest-path api-rust/Cargo.toml`.

## Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/health` | Estado de la API, red configurada y contadores |
| `GET` / `POST` | `/vaults` | Listar y registrar bóvedas (Main Treasury M-de-N / Smart Account 1-de-1) |
| `GET` | `/vaults/{id}` | Detalle de una bóveda |
| `GET` / `POST` | `/vaults/{id}/proposals` | Listar y crear propuestas multisig (`tx_cbor`, `threshold`, expiración) |
| `GET` | `/proposals/{id}` | Detalle de una propuesta (actualiza estado `expired` automáticamente) |
| `POST` | `/proposals/{id}/sign` | Agrega firma parcial (`partialSign = true`), valida miembro/expiración/no duplicado y promueve a `ready` al alcanzar quórum |
| `POST` | `/proposals/{id}/submitted` | Registra el `tx_hash` confirmado on-chain |
| `GET` / `POST` | `/streams` | Listar (filtrable por `?vault_id=`) y registrar streams de `Vesting` |
| `PATCH` | `/streams/{id}` | Actualizar estado de un stream (`active` / `claimed` / `cancelled`) |
| `GET` / `POST` | `/escrows` | Listar (filtrable por `?vault_id=`) y registrar `milestone_escrow` |
| `PATCH` | `/escrows/{id}` | Actualizar estado de un escrow (`locked` / `approved` / `refunded`) |
| `GET` | `/audit/{vault_id}` | Payload público de solo lectura para el Portal de Transparencia (`/audit/:id`) |
| `GET` | `/push/subscriptions` | Listar suscripciones Web Push de la PWA (filtrable por `?vault_id=`) |
| `POST` / `DELETE` | `/push/subscribe` | Registrar o eliminar una suscripción Web Push |
