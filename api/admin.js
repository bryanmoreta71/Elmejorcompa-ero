// Administración. Requiere la variable de entorno ADMIN_KEY.
//   Exportar a Excel:  /api/admin?accion=exportar&clave=TU_CLAVE
//   Reiniciar:         POST /api/admin?accion=reiniciar&clave=TU_CLAVE
const { cmd, pipeline, assertReady } = require('../lib/store');
const { candidatos, K, send, handler } = require('../lib/common');

module.exports = handler(async (req, res) => {
  const q = req.query || {};
  if (!process.env.ADMIN_KEY || q.clave !== process.env.ADMIN_KEY) return send(res, 403, { error: 'No autorizado.' });
  assertReady();
  const lista = ((await cmd('LRANGE', K.votantes, 0, -1)) || []).map((s) => JSON.parse(s));

  if (q.accion === 'exportar') {
    const names = Object.fromEntries(candidatos.map((c) => [c.id, c.nombre]));
    const rows = [['Nombre', 'Cedula', 'Voto por', 'Fecha'], ...lista.map((v) => [v.nombre, v.cedula, names[v.votoPor], v.votoEn])];
    const csv = rows.map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(',')).join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="votos.csv"');
    return res.status(200).send('﻿' + csv);
  }
  if (q.accion === 'reiniciar' && req.method === 'POST') {
    await pipeline([['DEL', K.votantes, K.conteo, ...lista.map((v) => K.voto(v.cedula))]]);
    return send(res, 200, { ok: true, borrados: lista.length });
  }
  send(res, 400, { error: 'Acción no válida.' });
});
