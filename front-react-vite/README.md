# front-react-vite

Frontend del proyecto (React + Vite + TypeScript). Corre contra Cardano **preprod**.

## Uso

```bash
cp .env.example .env   # completar VITE_PROVIDER_KEY
npm install
npm run dev
```

Desde la raíz del repo también se puede usar `just frontend`.

## Variables de entorno

| Variable | Descripción |
|---|---|
| `VITE_CARDANO_NETWORK` | Red (`preprod`) |
| `VITE_PROVIDER` | `blockfrost`, `koios` o `demeter` |
| `VITE_PROVIDER_KEY` | Key del proveedor de preprod, la pasa quien corre el front |
| `VITE_API_URL` | URL de `api-rust` |
