// What is plain data: an object or a list that hides no member in what it inherits. And how a name
// that came from outside is told.

const MAX_NAME = 40;

/** At most 40 characters of a name, never half of one. */
export function cut(name: string | number): string | number {
  if (typeof name === 'number' || name.length <= MAX_NAME) return name;
  let end = 0;
  for (let i = 0; i < MAX_NAME && end < name.length; i += 1) {
    end += (name.codePointAt(end) as number) > 0xffff ? 2 : 1;
  }
  return name.slice(0, end);
}

const OBJECT = new Set(Reflect.ownKeys(Object.prototype));
const LIST = new Set(Reflect.ownKeys(Array.prototype));

const adds = (proto: object, known: ReadonlySet<PropertyKey>) =>
  Reflect.ownKeys(proto).some((name) => !known.has(name));

/** `Object.prototype` of any realm, with nothing added in another one. */
const isObjectPrototype = (proto: object) =>
  proto === Object.prototype ||
  (Object.getPrototypeOf(proto) === null &&
    Object.hasOwn(proto, 'isPrototypeOf') &&
    !adds(proto, OBJECT));

/** An object that has no prototype or that of every object. */
export function isPlainObject(value: object): boolean {
  const proto: object | null = Object.getPrototypeOf(value);
  return proto === null || isObjectPrototype(proto);
}

/** A list, known to be one, that has no prototype or that of every list. */
export function isPlainList(value: object): boolean {
  const proto: object | null = Object.getPrototypeOf(value);
  if (proto === null || proto === Array.prototype) return true;
  const above: object | null = Object.getPrototypeOf(proto);
  return Array.isArray(proto) && above !== null && isObjectPrototype(above) && !adds(proto, LIST);
}
