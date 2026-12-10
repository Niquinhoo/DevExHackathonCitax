# Pitch: qué tenemos que contar

Las bases piden un pitch que muestre **una posible rentabilidad**. Si nos preseleccionan, se presenta en una videollamada grabada el 15/12. Si no, este contenido va como PDF a esta carpeta (`pitch/Pitch.pdf`) antes del 15/12 18:00 UTC.

El jurado evalúa ejecución técnica, innovación y aplicabilidad real, completitud, seguridad y uso correcto de `cardano-init` y `contracts-library`. Cada parte del pitch tiene que pegarle a alguno de esos puntos.

Duración sugerida: 5 minutos + preguntas. El evento es en inglés: conviene armar el PDF y la presentación en inglés.

---

## 1. Problema (30 s)
- ¿Qué problema DeFi resolvemos y para quién?
- Un dato o ejemplo concreto que lo haga tangible.

## 2. Solución (45 s)
- Qué hace el producto, en una oración.
- Por qué en Cardano (modelo eUTxO, costos predecibles, seguridad de los validators).
- Qué tiene de nuevo frente a lo que ya existe. → *innovación*

## 3. Demo (1 min 30 s)
- Flujo principal de punta a punta en el front, corriendo contra **preprod**.
- Mostrar la transacción en un explorer de preprod.
- Tener un video grabado de respaldo por si falla la red en vivo. → *completitud*

## 4. Cómo está hecho (1 min)
- Diagrama: front (React + Vite) → API (Rust) → off-chain (MeshJS) → validators (Aiken) en preprod.
- Qué generamos con `cardano-init` y qué contratos/helpers de `contracts-library` usamos (Use / Compose / Fork). → *herramientas*
- Tests: unitarios de los validators + end-to-end en devnet (`just test`). → *ejecución técnica*
- Seguridad: qué condiciones validan los contratos, qué ataques consideramos (doble satisfacción, datums maliciosos, control de firmantes, etc.). → *seguridad*
- Qué es nuevo y qué es preexistente (las bases lo piden).

## 5. Modelo de negocio y rentabilidad (1 min) ← obligatorio
- **Cómo gana plata:** fees por transacción, spread, suscripción, comisión sobre volumen, tesorería, etc.
- **Números:** usuarios o volumen esperado × fee = ingreso estimado. Un escenario conservador y uno optimista.
- **Costos:** infraestructura (proveedor de chain, hosting), auditoría de contratos, equipo.
- **Mercado:** tamaño del segmento DeFi en Cardano al que apuntamos (TVL, usuarios activos).
- **Competencia:** quién más lo hace y por qué ganamos.

## 6. Roadmap y equipo (30 s)
- Qué falta para mainnet: auditoría, features, liquidez.
- Integrantes y qué hizo cada uno.
- Cierre: una frase que resuma por qué vale la pena.

---

## Preguntas que nos pueden hacer
- ¿Por qué este diseño de validators y no otro?
- ¿Qué pasa si un usuario manda un datum o redeemer inválido?
- ¿Cómo escala con muchos usuarios a la vez (contención de UTxOs)?
- ¿Qué tomaron de `contracts-library` y qué escribieron ustedes?
- ¿De dónde sale la primera liquidez o los primeros usuarios?
- ¿Cuánto cuesta auditarlo y llevarlo a mainnet?

## Checklist del material
- [ ] Slides / PDF en inglés
- [ ] Diagrama de arquitectura
- [ ] Video de respaldo de la demo
- [ ] Direcciones de scripts y policy IDs a mano (están en el README)
- [ ] Números del modelo de negocio revisados
