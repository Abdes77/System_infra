// @vitest-environment node
// What the website chat's script is made of and what its bytes hold (TUI18S20): nothing of ours but the
// chat. It goes to every visitor of every customer's website, so a cookie's name, an address of the
// API behind the sign-in, a source map, a value of the machine that built it or the name of a
// workspace in it would be told to everybody. What the script does on a page and across workspaces is
// proven in packages/server/test/isolation/chat-script.test.ts.
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import { createAuth } from '../../../packages/server/src/auth/index.ts';
import { instanceOf } from '../../../packages/server/src/auth/instance.ts';
import { STEP_COOKIE } from '../../../packages/server/src/auth/signin-step.ts';
import { PORTAL_COOKIE } from '../../../packages/server/src/portal/session.ts';
import {
  INBOX_WIDGET_MESSAGES_PATH,
  INBOX_WIDGET_SESSION_PATH,
} from '../../../packages/server/src/routes/inbox-widget.ts';
import { SSO_SAML_COOKIE, SSO_STATE_COOKIE } from '../../../packages/server/src/sso/state.ts';
import { STAFF_COOKIE_PREFIX } from '../../../packages/server-admin/src/auth/instance.ts';
import { serverOptions, viteOf } from '../../dev/vite-app.mjs';
import { CHAT_PATH, chatScript } from '../chat-plugin.mjs';
import { bundleChat } from '../widget.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const repoRoot = join(import.meta.dirname, '..', '..', '..');
/** The names of two workspaces, each on its own host. */
const WORKSPACES = ['nordholm-tools', 'castello-foods'] as const;

let chat: Awaited<ReturnType<typeof bundleChat>>;
let dir: string;
beforeAll(async () => {
  chat = await bundleChat();
  dir = mkdtempSync(join(tmpdir(), 'chat-bytes-'));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('what the chat’s script is made of', () => {
  it('imports: every input is a file of the chat or a source of its client, and none is a stand-in for tests', () => {
    const inputs = Object.entries(chat.metafile.inputs);
    const files = inputs.map(([file]) => file);
    const ours = ['packages/inbox-widget-chat/', 'packages/inbox-widget-client/src/'];
    expect(files.filter((file) => !ours.some((folder) => file.startsWith(folder)))).toEqual([]);
    expect(files.filter((file) => /\.\.|(^|\/)(testing|test|node_modules)\//.test(file))).toEqual(
      [],
    );
    // Nor is one named that esbuild left outside.
    const imported = inputs.flatMap(([, { imports }]) => imports);
    expect(imported.length).toBeGreaterThan(10);
    expect(imported.filter(({ external, path }) => external || !files.includes(path))).toEqual([]);
    expect(Object.values(chat.metafile.outputs).flatMap(({ imports }) => imports)).toEqual([]);
    for (const folder of ours) expect(files.some((file) => file.startsWith(folder))).toBe(true);
  });
});

describe('the bytes of the chat’s script', () => {
  it('bytes: no name of a cookie of ours, as the server itself names them', async () => {
    const { authCookies } = await instanceOf(createAuth()).$context;
    const library = Object.values(authCookies).map(({ name }) => name);
    expect(library.length).toBeGreaterThan(1);
    expect(library).toContain(authCookies.sessionToken.name);
    const names = [
      ...library,
      ...library.map((name) => name.replace(/^__(Secure|Host)-/, '')),
      ...[STEP_COOKIE, PORTAL_COOKIE, SSO_STATE_COOKIE, SSO_SAML_COOKIE, STAFF_COOKIE_PREFIX],
    ];
    for (const name of names) expect(name.length).toBeGreaterThan(4);
    expect(names.filter((name) => chat.code.includes(name))).toEqual([]);
    expect(chat.code).not.toMatch(/\bcookie/i);
  });

  it('bytes: of the API only the chat’s two open paths, never /api/rpc', () => {
    expect(chat.code).not.toContain('/api/rpc');
    const paths = new Set(chat.code.match(/\/api\b[\w/.-]*/g));
    expect(paths).toEqual(new Set([INBOX_WIDGET_SESSION_PATH, INBOX_WIDGET_MESSAGES_PATH]));
  });

  it('bytes: no source map, no comment that names one, and no comment at all', () => {
    expect(chat.code).not.toMatch(/sourceMappingURL|sourceURL|sourcesContent|"mappings"/);
    expect(Object.keys(chat.metafile.outputs).filter((file) => file.endsWith('.map'))).toEqual([]);
    expect(chat.code).not.toMatch(/\/\*|(^|[\s;{}])\/\//);
  });

  it('bytes: nothing of the machine that built it: no variable of its environment, no folder, no name', async () => {
    const named = ['.env.example', '.env.test'].flatMap((file) => {
      const text = readFileSync(join(repoRoot, file), 'utf8');
      // The commented ones too: each can be set where it is built.
      return Object.keys(parseEnv(text.replace(/^#\s*(?=[A-Z][A-Z0-9_]*=)/gm, '')));
    });
    const names = [...new Set([...named, ...Object.keys(process.env), 'NODE_ENV', 'VERCEL_URL'])]
      // What Node, the loader and the two minifiers read to start at all.
      .filter(
        (name) =>
          !/^(PATH|HOME|NODE_(?!ENV$)|LD_|LANG$|LC_|ESBUILD_|SWC_|TMPDIR$|VITEST)/.test(name),
      );
    expect(names).toEqual(expect.arrayContaining(['ADMIN_AUTH_SECRET', 'APP_DOMAIN', 'APP_ENV']));
    const mark = `marked${process.pid}x`;
    const { PATH, HOME } = process.env;
    // On GitHub's machines Node ends with SIGSEGV before its first line when LANG names no language, so
    // the language gets a real value, and another than here: the comparison below still covers it.
    const LANG = process.env.LANG === 'POSIX' ? 'C.UTF-8' : 'POSIX';
    const env = { ...Object.fromEntries(names.map((name, i) => [name, `${mark}${i}`])), LANG };
    const builder = pathToFileURL(join(repoRoot, 'tools', 'build', 'widget.mjs')).href;
    const source = `
      const { bundleChat } = await import('${builder}');
      const marked = Object.values(process.env).filter((v) => v.startsWith('${mark}')).length;
      process.stdout.write(JSON.stringify({ marked, code: (await bundleChat()).code }));`;
    const printed = await new Promise<string>((done, failed) => {
      execFile(
        process.execPath,
        ['--input-type=module', '-e', source],
        { cwd: dir, env: { ...env, ...(PATH && { PATH }), ...(HOME && { HOME }) } },
        (error, stdout, stderr) => {
          if (!error) return done(stdout);
          // A process that crashes says nothing on stderr: how it ended is all there is to read.
          const { code, signal } = error;
          const wrote = `${stdout.length} characters written`;
          failed(new Error(`the build ended with ${code ?? signal}, ${wrote}: ${stderr}`));
        },
      );
    });
    const built = JSON.parse(printed) as { marked: number; code: string };
    expect(built.marked).toBe(names.length);
    expect(built.code).not.toContain(mark);
    // Whatever way a value could be written into it: with others it is the same script.
    expect(built.code === chat.code, 'the same bytes with another environment').toBe(true);
    for (const own of [repoRoot, dir, homedir()]) {
      expect(chat.code).not.toContain(own);
    }
  }, 30_000);

  it('bytes: equal on the hosts of two workspaces, and neither’s name in them', async () => {
    writeFileSync(join(dir, 'index.html'), '<!doctype html><p>the app</p>');
    const probe: Server = createHttpServer();
    await new Promise<void>((done) => probe.listen(0, '127.0.0.1', done));
    const { port } = probe.address() as AddressInfo;
    await new Promise((done) => probe.close(done));
    const get = (host: string) =>
      new Promise<{ status: number | undefined; bytes: Buffer }>((done, failed) => {
        const headers = { host: `${host}:${port}`, referer: `https://${host}/`, cookie: 'a=b' };
        const req = request(
          { host: '127.0.0.1', port, path: CHAT_PATH, agent: false, headers },
          (res) => {
            const parts: Buffer[] = [];
            res.on('data', (part: Buffer) => parts.push(part));
            res.on('error', failed);
            res.on('end', () => done({ status: res.statusCode, bytes: Buffer.concat(parts) }));
          },
        );
        req.on('error', failed);
        req.end();
      });

    const { createServer } = await viteOf('client');
    const server = await createServer({
      root: dir,
      configFile: false,
      logLevel: 'silent',
      plugins: [chatScript()],
      server: serverOptions(port, 9),
    });
    try {
      await server.listen();
      const served = [];
      for (const workspace of WORKSPACES) served.push(await get(`${workspace}.ws.localhost`));
      expect(served.map(({ status }) => status)).toEqual([200, 200]);
      const [first, second] = served.map(({ bytes }) => bytes);
      expect(first?.equals(second as Buffer)).toBe(true);
      expect(first?.toString('utf8') === chat.code, 'the bytes of bundleChat()').toBe(true);
      for (const { bytes } of served) {
        for (const workspace of [...WORKSPACES, 'ws.localhost']) {
          expect(bytes.includes(workspace)).toBe(false);
        }
      }
    } finally {
      await server.close();
    }
  });
});
