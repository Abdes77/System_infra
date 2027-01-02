// TOF1-F6: a worker that met an uncaught exception ends, whatever comes while it waits for its report:
// an error output that is closed, or more exceptions. Each case is a process of its own.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const childFile = fileURLToPath(new URL('./fixtures/stray-child.ts', import.meta.url));

/** How long the worker waits for its report, and what a busy machine may take on top of it. */
const ENDS_WITHIN_MS = 2_000 + 6_000;

/** How the child ended after its first exception: `code` is null when it had to be killed. */
async function endOf(
  mode: 'output' | 'again',
): Promise<{ code: number | null; exceptions: number }> {
  const child = spawn(process.execPath, ['--import', 'tsx', childFile, mode], {
    cwd: root,
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  let said = '';
  child.stdout.on('data', (data) => {
    said += String(data);
  });
  // `close` comes once its output was read to the end.
  const exited = once(child, 'close');
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([once(child.stdout, 'data'), exited]);
    // Not a child that failed while it loaded: that ends with 1 as well.
    expect(said).toBe('ready\n');
    timer = setTimeout(() => child.kill('SIGKILL'), ENDS_WITHIN_MS);
    child.stdin.end();
    const [code] = (await exited) as [number | null];
    return { code, exceptions: Number(/^exceptions (\d+)$/m.exec(said)?.[1]) };
  } finally {
    clearTimeout(timer);
    child.kill('SIGKILL');
  }
}

describe('a worker after an uncaught exception', () => {
  it('ends although its error output is closed', { timeout: 30_000 }, async () => {
    // The errors of the output are none.
    expect(await endOf('output')).toEqual({ code: 1, exceptions: 1 });
  });

  it('ends although each exception brings another one', { timeout: 30_000 }, async () => {
    const { code, exceptions } = await endOf('again');
    expect(code).toBe(1);
    expect(exceptions).toBeGreaterThan(1);
  });
});
