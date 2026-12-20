// A hosted entry that loads a `.ts` file at run time through a computed URL: esbuild cannot see
// it, so the bundle builds, and only plain node shows that the function does not start.
const late = await import(new URL('./late.ts', import.meta.url).href);

export default (_req: unknown, res: { end: (text: string) => void }) => res.end(String(late.value));
