// `tools/db/lib.mjs` is plain JavaScript; the scratch helper of packages/db/test uses this part of it.
declare module '*/db/lib.mjs' {
  export function dropDatabase(name: string): Promise<void>;
}
