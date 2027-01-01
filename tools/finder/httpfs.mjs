// The one way DuckDB's extension `httpfs` is loaded, which reads the public bucket. It is an
// executable that DuckDB fetches from the network when it is asked for, over http.
//
// What DuckDB checks itself, when it loads one: the signature of the publisher (or of DuckDB's
// community repository), and that the file was made for this version of the engine and this platform.
// It does not check which build it is: the file under the same address may be replaced. So its bytes
// are compared here with those that were read when this version was taken in, before it is loaded.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const text = (value) => `'${value.replaceAll("'", "''")}'`;

/** The version of `@duckdb/node-api` the hashes are for. A new one needs new hashes. */
export const ENGINE = 'v2.0.1';
/**
 * SHA-256 of the unpacked file by platform, read on 24 December 2026 from
 * `extensions.duckdb.org/v2.0.1/<platform>/httpfs.duckdb_extension.gz`.
 */
export const HTTPFS = {
  linux_amd64: 'b66f800b84197768a9cc4d65c293d824c94f37f04b3d640c970d2e79aad8f7b0',
  linux_arm64: 'd8bb1c0ecb28ca10c6be7d293f1518875bd1f0054beda8b5ffdde3b4436cbac3',
  osx_amd64: 'f6326677b73721aca56fa176f28541cbb5006d883617a8586e8d77e213111437',
  osx_arm64: '883b9f2626acd76c4fbe30aa452101465ad0e46adc1fe26b6c36447743b3ba17',
  windows_amd64: '2e8e602284d6d0baadab8bed2146fffb2b7c4e693567d077d7eb36b8c692baad',
};

/**
 * What a database that reads the open data is opened with: DuckDB neither fetches nor loads an
 * extension by itself, so nothing gets past the check here.
 */
export const NO_EXTENSIONS = {
  autoinstall_known_extensions: 'false',
  autoload_known_extensions: 'false',
};

/**
 * Fetches `httpfs` into `folder` and loads it when it is the one that is known; otherwise it throws
 * and nothing is loaded. What lies in the user's own folder of extensions is not looked at.
 * @param {(sql: string) => Promise<Record<string, any>[]>} run one statement on the database
 * @param {string} folder of the caller, who removes it
 * @param {Record<string, string>} [known] for tests
 */
export async function loadHttpfs(run, folder, known = HTTPFS) {
  const [{ platform }] = await run('pragma platform');
  const expected = Object.hasOwn(known, platform) ? known[platform] : undefined;
  if (!expected)
    throw new Error(`httpfs: its hash for ${platform} is not known; nothing was loaded`);
  await run(`set extension_directory = ${text(folder)}`);
  await run('install httpfs from core');
  const [{ path }] = await run(
    "select install_path as path from duckdb_extensions() where extension_name = 'httpfs'",
  );
  const found = createHash('sha256').update(readFileSync(path)).digest('hex');
  if (found !== expected)
    throw new Error(
      `httpfs: the file fetched for ${platform} is not the known one; nothing was loaded`,
    );
  await run(`load ${text(path)}`);
}
