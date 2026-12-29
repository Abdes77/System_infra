// The command `pnpm db:parts` (`tools/db/parts.mjs`) is plain JavaScript; the archive's slow test
// uses this part of it.
declare module '*/db/parts.mjs' {
  export function main(
    argv: string[],
    io?: { out?: (line: string) => void; err?: (line: string) => void },
    env?: Record<string, string | undefined>,
  ): Promise<number>;
}
