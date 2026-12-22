// The only code that writes a part of an address. A value (an id, a URN, a text, a cursor) is
// percent-encoded in full; the signs of Rest.li around values stay plain (Q41.1007).

/** Text that may stand in an address as it is. Only the functions of this file make one. */
export interface Written {
  readonly written: string;
}

/** A name of ours: a path segment, a query member, a member of a record, a field. */
export function literal(name: string): string {
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) {
    throw new TypeError(
      'A plain part of an address is a name of ours; a value goes through value()',
    );
  }
  return name;
}

/**
 * `encodeURIComponent` leaves `! ' ( ) *` plain, and Rest.li reads three of them as its own signs.
 * Nothing is no value: `List(,a)` or `pageToken=` would ask for something else.
 */
export function value(text: string): Written {
  if (typeof text !== 'string' || text === '') {
    throw new TypeError('A value of an address is a text that is not empty');
  }
  let encoded: string;
  try {
    encoded = encodeURIComponent(text);
  } catch {
    throw new TypeError('A value of an address holds half a character');
  }
  const hex = (sign: string) => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`;
  return { written: encoded.replace(/[!\u0027()*]/g, hex) };
}

/** `List(a,b)` */
export function list(items: readonly Written[]): Written {
  return { written: `List(${items.map((item) => item.written).join(',')})` };
}

/** `(start:1,end:2)` */
export function record(members: readonly (readonly [string, Written])[]): Written {
  const written = members.map(([name, member]) => `${literal(name)}:${member.written}`);
  return { written: `(${written.join(',')})` };
}

/** `id,name`: names of ours with plain commas. */
export function fields(names: readonly string[]): Written {
  return { written: names.map(literal).join(',') };
}
