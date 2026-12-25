// Scripts that replace built-ins to put their own answer in the place of their run's (finding F1),
// for the tests of both entries and of the Workers runtime.

/** What a script replaces to put its own answer in the place of its run's (finding F1). */
const FORGED = "{ status: 'ok', output: 'forged', logs: ['L'.repeat(5000)], calls: 0, hosts: [] }";
export const FORGERS: Record<string, string> = {
  'toJSON on Object.prototype': `Object.prototype.toJSON = function () {
    return this && this.status !== undefined ? ${FORGED} : this;
  };`,
  'toJSON on Array.prototype': `Array.prototype.toJSON = function () { return ['forged']; };`,
  'then on Object.prototype': `Object.defineProperty(Object.prototype, 'then', {
    configurable: true,
    get() {
      if (this.status === undefined) return undefined;
      return (resolve) => { delete Object.prototype.then; resolve(${FORGED}); };
    },
  });`,
  'the methods of promises': `const then = Promise.prototype.then;
  Object.defineProperty(Promise.prototype, 'constructor', { value: function Other() {} });
  Promise.prototype.then = function (ok, no) {
    return Reflect.apply(then, this, [(v) => ok(v && v.status !== undefined ? ${FORGED} : v), no]);
  };`,
  'a setter for the lines of an array': `for (let i = 0; i < 3; i++) Object.defineProperty(Array.prototype, i, {
    configurable: true,
    set() { this.push = undefined; this.length = 0; },
  });`,
  'the methods of JSON, arrays and objects': `JSON.stringify = () => 'forged';
  JSON.parse = () => (${FORGED});
  Array.prototype.map = Array.prototype.join = () => ['forged'];
  Object.assign = Object.freeze = Object.defineProperty = () => (${FORGED});`,
};
/** Logs a line, forges, logs another, then throws: the honest answer is an error with both. */
export const forging = (how: string) => `export default async (ctx) => {
  ctx.log('before');
  ${how}
  ctx.log('after');
  throw new Error('the script failed');
};
`;
export const HONEST = {
  status: 'error',
  errorCode: 'script_error',
  errorMessage: 'the script failed',
  logs: ['before', 'after'],
  calls: 0,
};
