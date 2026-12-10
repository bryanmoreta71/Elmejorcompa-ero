const { candidatos, cerrada, send, handler } = require('../lib/common');
// La foto especial del ganador solo se entrega cuando las urnas están cerradas.
const lista = cerrada ? candidatos : candidatos.map(({ fotoGanador, ...c }) => c);
module.exports = handler(async (req, res) => send(res, 200, lista));
