// The JSON files. What each one must give is in `test/cases/json.ts`. They are written as text,
// not with `JSON.stringify`, wherever the way a value is written matters.
import { joined, type Maker, repeated, utf8, utf8Marked, utf16 } from './bytes.ts';

const CITIES = '[{"name":"Jürgen","city":"Köln"},{"name":"Zoë","city":"Zürich"}]';

/** `count` values written by `item`, separated by commas. */
const list = (count: number, item: (i: number) => string) =>
  Array.from({ length: count }, (_, i) => item(i + 1)).join(',');

export const fixed = {
  array: () =>
    utf8('[\n  {"name": " Ada ", "city": "London"},\n  {"name": "Bob", "city": "Paris"}\n]\n'),
  'object-of-arrays': () =>
    utf8('{"clients":[{"id":1,"name":"Ada"},{"id":2,"name":"Bob"}],"orders":[{"no":"A-1"}]}'),
  'other-keys': () =>
    utf8(
      '{"exported":"2026-01-01","clients":[{"id":1}],"meta":{"a":1},"tags":["x","y"],"none":[],"nothing":null}',
    ),
  flatten: () =>
    utf8(
      '[{"id":1,"a":{"b":1,"c":{"d":2,"e":[true,null]},"t":["x"]},"list":[1,"two",{"k":3}],"no":[],"empty":{}}]',
    ),
  'name-clash': () => utf8('[{"a.b":1,"a":{"b":2}},{"a":{"b":3}},{"a.b":4}]'),
  union: () => utf8('[{"a":{"x":1},"b":1},{"c":2,"b":3},{"a":{"y":4}}]'),
  'utf8-mark': () => utf8Marked(CITIES),
  'utf16le-mark': () => utf16(`\uFEFF${CITIES}`, 'le'),
  'utf16le-no-mark': () => utf16(CITIES, 'le'),
  numbers: () =>
    utf8(
      '[{"a":1.0,"b":1e3,"c":1E-7,"d":-0,"e":0.1,"f":1e21,"g":-1.50,"h":1.7976931348623157e308,"i":5e-324,"j":123456789012}]',
    ),
  'big-ids': () =>
    utf8(
      '[{"id":1234567890123456788,"other":9007199254740993,"ref":{"x":{"id":1234567890123456789}}},{"id":1234567890123456789,"other":12345678901234567890,"ref":{"x":[-9007199254740993]}}]',
    ),
  'typed-values': () =>
    utf8(
      '[{"t":true,"f":false,"n":null,"e":"","s":" ","u":"\\u00fc\\n\\"\\ud83d\\ude00","z":"007"}]',
    ),
  'empty-rows': () => utf8('[{"a":null},{"a":1,"b":""},{"a":"","b":null},{},{"b":2}]'),
  'repeated-key': () => utf8('[{"a":1,"b":2,"a":3}]'),
  'not-objects': () => utf8('[1,{"a":1},"x",null,[{"a":9}],{"a":2}]'),
  'not-objects-in-key': () => utf8('{"list":[{"a":1},5,{"a":2}],"other":[{"b":1}]}'),
  'empty-table': () => utf8('{"a":[{}],"b":[{"x":1}],"c":[{"y":null}]}'),
  'empty-key': () => utf8('[{"":1,"a":2}]'),
  'text-name': () => utf8('\r\n\t [{"a":1}] \n'),
  'no-name': () => utf8('[{"a":1}]'),
  'long-values': () =>
    utf8('[{"abcdefghijkl":"0123456789","b":[1,2,3,4,5,6,7]},{"b":"0123456789a"}]'),
} satisfies Record<string, Maker>;

const nested = (levels: number) => '['.repeat(levels) + ']'.repeat(levels);

export const hostile = {
  'deep-arrays': () => repeated('[', 200_000),
  'deep-objects': () => repeated('{"a":', 200_000),
  'deep-closed': () => utf8(nested(200_000)),
  // The array of rows and the row are two levels, the value holds the rest.
  'depth-1000': () => utf8(`[{"a":${nested(998)}}]`),
  'depth-1001': () => utf8(`[{"a":${nested(999)}}]`),
  'proto-keys': () =>
    utf8(
      '[{"__proto__":{"polluted":"yes"},"constructor":"c","toString":"t","toJSON":"j","hasOwnProperty":"h"},{"constructor":{"prototype":"p"},"x":{"y":{"toJSON":1,"__proto__":2}}}]',
    ),
  'proto-tables': () =>
    utf8('{"__proto__":[{"a":1}],"constructor":[{"b":2}],"toString":5,"toJSON":[{"c":3}]}'),
  'cut-off': () => utf8('[{"a":1},{"a":2},{"a":'),
  'keys-501': () => utf8(`[${list(501, (i) => `{"k${i}":1}`)}]`),
  // 600 values, but 300 rows of 300 columns.
  'sparse-rows': () => utf8(`[${list(300, (i) => `{"k${i}":1}`)}]`),
  'empty-objects-rows': () => joined(utf8('[{}'), repeated(',{}', 200_000), utf8(']')),
  'empty-arrays-rows': () => joined(utf8('[[]'), repeated(',[]', 200_000), utf8(']')),
  'empty-objects-cells': () => joined(utf8('[{}'), repeated(',{}', 200_000), utf8(']')),
  'empty-arrays-cells': () => joined(utf8('[{"a":[[]'), repeated(',[]', 200_000), utf8(']}]')),
  'rows-over-in-key': () => joined(utf8('{"a":[{"b":1}'), repeated(',{"b":1}', 1_000), utf8(']}')),
  'top-level-keys': () => utf8(`{"a":[{"b":1}],${list(100, (i) => `"k${i}":1`)}}`),
  'tables-over': () => utf8('{"a":[{"x":1}],"b":[{"x":1}],"c":[{"x":1}]}'),
  'skipped-300': () => utf8(`{"clients":[{"id":1}],${list(300, (i) => `"k${i}":${i}`)}}`),
  'long-key': () => utf8(`{"${'k'.repeat(250)}":1,"clients":[{"id":1}]}`),
  'long-number': () => joined(utf8('[{"a":'), repeated('7', 200_000), utf8(',"b":1}]')),
  'empty-array': () => utf8('[]'),
  'empty-object': () => utf8(' {} '),
  'no-object': () => utf8('[1,"x",null]'),
  'no-table': () => utf8('{"a":1,"b":[1,2],"c":{"d":[{"e":1}]}}'),
} satisfies Record<string, Maker>;
