// Side agents only: every Node connection of this shell to port 5432 goes to SIDE_PORT instead.
const net = require('node:net');
const orig = net.Socket.prototype.connect;
const fix = (a) => {
  if (Array.isArray(a)) { const c = a.slice(); for (const s of Object.getOwnPropertySymbols(a)) c[s] = a[s]; c[0] = fix(c[0]); return c; }
  if (a && typeof a === 'object' && Number(a.port) === 5432) return { ...a, port: Number(process.env.SIDE_PORT) };
  if ((typeof a === 'number' || typeof a === 'string') && Number(a) === 5432) return Number(process.env.SIDE_PORT);
  if (typeof a === 'string' && a.includes('.s.PGSQL.5432')) return a.replace('.s.PGSQL.5432', '.s.PGSQL.' + process.env.SIDE_PORT);
  return a;
};
net.Socket.prototype.connect = function (...args) { args[0] = fix(args[0]); return orig.apply(this, args); };
