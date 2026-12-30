// How a child process of a measure talks to it (`child` of shared.mjs): a command comes as one line
// of JSON on stdin, its answer goes out as one line, and so does what the process tells of itself.
import { createInterface } from 'node:readline';

// Whatever the product logs with console.log goes the same way and is passed over by the reader.
const print = (mark: string, value: object) =>
  process.stdout.write(`${mark} ${JSON.stringify(value)}\n`);

/** Tells the measure something it did not ask for. */
export const note = (kind: string, value: object): void => {
  print('KUP_NOTE', { kind, ...value });
};

/**
 * Answers commands by their name, several at once when they are asked so, until stdin is closed.
 * When the measure is gone, however it ended, so is this process.
 */
export function serve(commands: Record<string, (input: never) => Promise<unknown>>): void {
  const lines = createInterface({ input: process.stdin });
  lines.on('line', async (line) => {
    const { n, name, input } = JSON.parse(line) as { n: number; name: string; input: never };
    try {
      const command = commands[name];
      if (!command) throw new Error(`no command "${name}"`);
      print('KUP_ANSWER', { n, value: (await command(input)) ?? null });
    } catch (error) {
      print('KUP_ANSWER', { n, error: error instanceof Error ? error.message : String(error) });
    }
  });
  lines.on('close', () => process.exit(0));
}
