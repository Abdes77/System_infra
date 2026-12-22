// Track T13C, planner's check helpers (run with `pnpm exec tsx`). Not product code.
export const bad = [];
export const ok = (cond, message) => {
  if (!cond) bad.push(message);
};
export const setEnv = (name, value) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};
/** Runs `fn` and returns the error it threw (or rejected with), else null. */
export async function thrown(fn) {
  try {
    await fn();
    return null;
  } catch (error) {
    return error ?? new Error('undefined thrown');
  }
}
/** An Anthropic Messages API answer as JSON, for a stubbed fetch. */
export function message({ model, stop, content, usage }) {
  return new Response(
    JSON.stringify({
      id: 'msg_check',
      type: 'message',
      role: 'assistant',
      model,
      content,
      stop_reason: stop,
      stop_sequence: null,
      usage: usage ?? { input_tokens: 30, output_tokens: 12 },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}
/**
 * Replaces the global fetch with a queue of answers. Each answer is a function of the request
 * body (parsed JSON) and the URL. Returns the list of requests seen.
 */
export function stubFetch(answers) {
  const seen = [];
  globalThis.fetch = async (url, init) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    const headers = Object.fromEntries(new Headers(init?.headers ?? {}).entries());
    seen.push({ url: String(url), body, headers });
    const next = answers.shift();
    if (!next) throw new Error('check: no stubbed answer left');
    return next(body, String(url));
  };
  return seen;
}
export function finish(name) {
  if (bad.length) {
    console.error(`${name} check failed:\n${bad.map((b) => `  - ${b}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`${name} check ok`);
  process.exit(0);
}
