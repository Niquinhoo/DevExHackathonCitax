# api-rust

API del proyecto en Rust (Axum + Tokio).

## Uso

```bash
cp .env.example .env   # completar PROVIDER_KEY
cargo run
```

Desde la raíz del repo también se puede usar `just api`.

## Endpoints

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/health` | Estado de la API y red configurada |
