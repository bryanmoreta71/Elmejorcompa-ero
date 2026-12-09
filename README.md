# 🏆 El Mejor Compañero — Votación

Página sencilla para que el equipo vote por el mejor compañero de la empresa.

1. La persona escribe su **nombre** y su **número de cédula**.
2. Ve las tarjetas con foto y nombre, y con **un clic** queda registrado su voto.
3. Se muestran los **resultados en vivo** y la lista de personas que han votado.

## Cómo evita el fraude

- **Una cédula = un voto.** El servidor lo comprueba. Si alguien vuelve a entrar al link con la misma cédula, aunque cambie el nombre, el voto se rechaza.
- **Token de un solo uso:** al registrarse, la persona recibe un código que sirve para un solo voto.
- **Límite de intentos por IP** para que nadie pueda probar cédulas al azar.
- **Padrón opcional (recomendado):** si creas `data/padron.json`, solo podrán votar las cédulas de esa lista. Así nadie puede inventar una cédula.
  ```json
  [
    { "cedula": "1712345678", "nombre": "Juan Pérez" },
    { "cedula": "0923456789", "nombre": "María Ruiz" }
  ]
  ```
- En la lista pública, las cédulas aparecen ocultas (`******5678`).

## Poner las fotos y nombres

1. Copia las fotos en `public/fotos/` (por ejemplo `ana.jpg`). Lo ideal es que sean cuadradas.
2. Edita `data/candidatos.json`:
   ```json
   { "id": "ana", "nombre": "Ana Torres", "cargo": "Contabilidad", "foto": "/fotos/ana.jpg" }
   ```
   Si falta una foto, se muestran las iniciales sobre un fondo de color.

## Ejecutar

Necesitas Node.js 18 o superior. No hace falta instalar nada más.

```bash
npm start
# abre http://localhost:3000
```

Variables opcionales:
- `PORT`: puerto (3000 por defecto).
- `ADMIN_KEY`: clave de administración que habilita:
  - `GET /api/admin/exportar?clave=TU_CLAVE`: descarga los votos en un archivo CSV (Excel).
  - `POST /api/admin/reiniciar?clave=TU_CLAVE`: borra todos los votos.
- `DATA_DIR`: carpeta donde se guarda `votos.json`.

## Publicarlo en internet

Funciona en cualquier servicio que ejecute Node.js, como Render, Railway o un VPS. El comando de inicio es `npm start`.
⚠️ Usa un disco persistente y apunta `DATA_DIR` a ese disco. Si no lo haces, los votos se pueden borrar cuando el servicio se reinicie.
