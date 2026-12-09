const { candidatos, send, handler } = require('../lib/common');
module.exports = handler(async (req, res) => send(res, 200, candidatos));
