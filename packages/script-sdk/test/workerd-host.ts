// Runs runtime files and a script in `workerd`, the open-source Workers runtime (Apache-2.0, a
// development dependency), with the compatibility date the Cloudflare adapter pins. Node's globals
// are laid out differently (its `fetch` is an own property of `globalThis`, its `Response` has its
// own `body`), so only this shows what a script meets in production. Everything stays on the
// machine: the worker listens on 127.0.0.1 and nothing but the tests' own servers is asked.
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';

export interface WorkerdHost {
  /** Sends one request body as the dispatch Worker does and answers status and text. */
  send(body: string): Promise<{ status: number; body: string }>;
  /** What the process wrote on its own standard output and standard error: the platform's log. */
  log(): string;
  close(): Promise<void>;
}

/** The binary: the package's own launcher asks for its platform package the same way. */
function binary(): string {
  const own = createRequire(import.meta.url).resolve('workerd/package.json');
  const platform = `${process.platform === 'win32' ? 'windows' : process.platform}-${process.arch === 'x64' ? '64' : process.arch}`;
  return createRequire(own).resolve(
    `@cloudflare/workerd-${platform}/bin/workerd${process.platform === 'win32' ? '.exe' : ''}`,
  );
}

/**
 * Starts one worker made of `modules` (name to source, the first one is the entry). `outbound`
 * lets it reach servers of this machine, as no outbound Worker stands in front of it here.
 */
export async function startWorkerd(
  modules: Record<string, string>,
  compatibilityDate: string,
): Promise<WorkerdHost> {
  const dir = await mkdtemp(join(tmpdir(), 'workerd-'));
  const names = Object.keys(modules);
  for (const name of names) await writeFile(join(dir, name), modules[name] as string);
  await writeFile(
    join(dir, 'config.capnp'),
    `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [
    (name = "main", worker = (
      modules = [${names.map((n) => `(name = "${n}", esModule = embed "${n}")`).join(', ')}],
      compatibilityDate = "${compatibilityDate}",
      globalOutbound = "net",
    )),
    (name = "net", network = (allow = ["private", "public"])),
  ],
  sockets = [(name = "http", address = "127.0.0.1:0", http = (), service = "main")],
);
`,
  );
  const child = spawn(binary(), ['serve', 'config.capnp', '--control-fd=3'], {
    cwd: dir,
    stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
  });
  let written = '';
  for (const stream of [child.stdout, child.stderr] as Readable[]) {
    stream.on('data', (chunk: Buffer) => {
      written += chunk.toString('utf8');
    });
  }
  const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
  const close = async () => {
    child.kill('SIGKILL');
    await closed;
    await rm(dir, { recursive: true, force: true });
  };
  let port: number;
  try {
    port = await new Promise<number>((resolve, reject) => {
      let text = '';
      (child.stdio[3] as Readable).on('data', (chunk: Buffer) => {
        text += chunk.toString('utf8');
        const found = /"port"\s*:\s*(\d+)/.exec(text);
        if (found) resolve(Number(found[1]));
      });
      child.once('error', reject);
      child.once('close', () => reject(new Error(`workerd did not start:\n${written}`)));
    });
  } catch (error) {
    await close();
    throw error;
  }
  return {
    async send(body) {
      const res = await fetch(`http://127.0.0.1:${port}/run`, { method: 'POST', body });
      return { status: res.status, body: await res.text() };
    },
    log: () => written,
    close,
  };
}
