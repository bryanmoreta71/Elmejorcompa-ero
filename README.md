# 🗳️ Elección Interna 2026 · Mejor Compañero

Página de votación con diseño de **papeleta electoral** para elegir al mejor compañero de la empresa. Está pensada sobre todo para votar desde el **celular**.

**Cómo funciona:**
1. **Junta Receptora del Voto:** la persona escribe su nombre y su número de cédula.
2. **Papeleta:** ve los casilleros con foto, número de lista y nombre. Al tocar uno, se marca una **X** y el voto queda registrado al instante.
3. **Certificado de votación:** la papeleta entra en la urna y aparece un certificado con el sello "SUFRAGÓ".
4. **Escrutinio en vivo:** ranking y lista de las personas que ya votaron. Se actualiza solo cada pocos segundos.

## Publicar en Vercel (paso a paso)

1. Sube el repositorio a Vercel como siempre. No requiere ajustes: Vercel sirve `public/` y las funciones de `api/`.
2. **Conecta la base de datos (obligatorio).** Sin ella no se pueden guardar los votos:
   - En Vercel, abre tu proyecto, ve a **Storage**, elige **Create Database** y selecciona **Upstash → Redis** (tiene plan gratis).
   - Conéctala al proyecto. Vercel agrega solo las variables `KV_REST_API_URL` y `KV_REST_API_TOKEN` (o `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`).
   - Haz **Redeploy**.
3. (Opcional) En **Settings → Environment Variables**, agrega `ADMIN_KEY` con una clave secreta:
   - Descargar los votos en Excel: `https://TU-PAGINA.vercel.app/api/admin?accion=exportar&clave=TU_CLAVE`
   - Borrar todos los votos (antes de empezar la votación real):
     `curl -X POST "https://TU-PAGINA.vercel.app/api/admin?accion=reiniciar&clave=TU_CLAVE"`

## Cómo evita el fraude

- **Una cédula = un voto.** Lo comprueba el servidor con una operación atómica de Redis (`SET NX`). Aunque alguien entre otra vez al link o mande dos votos al mismo tiempo, solo cuenta uno.
- **Token de un solo uso**, que vence a los 30 minutos.
- **Límite de 15 intentos cada 10 minutos por conexión**, para que nadie pueda probar cédulas al azar.
- **Padrón opcional (muy recomendado):** crea `data/padron.json` y solo podrán votar las cédulas de esa lista. Así nadie puede inventar una cédula.
  ```json
  [
    { "cedula": "1712345678", "nombre": "Juan Pérez" },
    { "cedula": "0923456789", "nombre": "María Ruiz" }
  ]
  ```
  ⚠️ Si el repositorio es público, el padrón quedaría visible. En ese caso, mantén el repositorio privado.
- En la página, las cédulas aparecen ocultas (`******5678`).

## Fotos y candidatos

1. Copia las fotos en `public/fotos/`. Lo ideal es que sean cuadradas o verticales.
2. Edita `data/candidatos.json`:
   ```json
   { "id": "juan", "nombre": "Juan Pérez", "tienda": "taberna", "foto": "/fotos/juan.jpg" }
   ```
   - `tienda`: `"taberna"` o `"bodegon"`. Pone el logo de la tienda en el casillero, en lugar del partido político.
   - El código del casillero se pone solo: T1, T2… para La Taberna y B1, B2… para Bodegón.
   - Si falta la foto, se muestra la silueta gris, igual que en la papeleta oficial.

Los logos están en `public/logos/`.

## Diseño de la papeleta

El formato está inspirado en las papeletas de las seccionales 2026 de Ecuador: fondo salmón, título naranja, código de barras, la franja "SE ELIGE UN (1)…" y casilleros con código, foto, nombre y recuadro para marcar. Los colores están en `public/styles.css`, dentro de `.papeleta`.

## Probar en tu computador

```bash
npm install && npm run dev   # http://localhost:3000  (sin Redis guarda en memoria, solo para pruebas)
```
