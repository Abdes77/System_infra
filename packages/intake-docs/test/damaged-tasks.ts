// The entry of the reading process of damaged.test.ts: the package's own tasks, but an error that no
// reader expected, which the package's entry turns into `corrupt` and keeps to itself, is told in
// `detail`, by its class and the place in the package that it came through.
import { serve } from '../src/process/entry.ts';

/** Before the class of the error. */
const UNEXPECTED = 'unexpected ';

function told(error: unknown): string {
  const { name, stack = '' } = error instanceof Error ? error : new Error(String(error));
  const place = /intake-docs\/src\/([\w./-]+:\d+)/.exec(stack)?.[1] ?? 'a package';
  return `${UNEXPECTED}${name} in ${place}`;
}

await serve({
  read: async () => {
    const { readHere } = await import('../src/core.ts');
    return async (input, emit) => {
      try {
        return await readHere(input, emit);
      } catch (error) {
        return { code: 'corrupt', detail: told(error) };
      }
    };
  },
  draw: async () => (await import('../src/pictures/page.ts')).drawHere,
});
