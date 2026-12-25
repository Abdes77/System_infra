// For the tests of `binding.ts`: bindings that need no platform, and the sources of the server.
import { readdirSync, readFileSync } from 'node:fs';
import type { AdsBinding } from '../../src/advertising/binding.ts';
import { ADS_PLATFORMS, type BuiltAdsPlatform } from '../../src/advertising/transport/platforms.ts';
import type { AdsWire } from '../../src/advertising/wire.ts';

export const PLATFORMS = Object.keys(ADS_PLATFORMS) as BuiltAdsPlatform[];

/** The simplest binding: no optional member. Its wire can do nothing. */
export function aBinding(
  platform: BuiltAdsPlatform = 'google',
  change: Partial<AdsBinding> = {},
): AdsBinding {
  return {
    platform,
    connectorKey: ADS_PLATFORMS[platform].connector,
    feature: ADS_PLATFORMS[platform].feature,
    wire: { platform } as AdsWire,
    leads: null,
    results: null,
    ...change,
  };
}

const ROOT = new URL('../../../../', import.meta.url);
export const ADVERTISING = 'packages/server/src/advertising/';

export interface Source {
  /** Its path below the repository. */
  file: string;
  /** Its text without the comments that begin a line. What stands behind such a comment is code and stays. */
  code: string;
}

export const withoutComments = (text: string): string =>
  text.replace(/^\s*(?:\/\/.*|\*\/|\/?\*(?:(?!\*\/).)*(?:\*\/)?)/gm, '');

/** Every source file of the server. */
export function serverSources(): Source[] {
  const folder = 'packages/server/src/';
  return readdirSync(new URL(folder, ROOT), { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => ({
      file: `${folder}${name}`,
      code: withoutComments(readFileSync(new URL(`${folder}${name}`, ROOT), 'utf8')),
    }));
}

/** The files whose code has one of these names, `except` aside. A name in any form counts: imported under
 *  another one, behind a namespace, exported again. */
export function filesNaming(
  sources: readonly Source[],
  names: readonly string[],
  except: (file: string) => boolean,
): string[] {
  const naming = new RegExp(`\\b(?:${names.join('|')})\\b`);
  return sources.filter(({ file, code }) => !except(file) && naming.test(code)).map((s) => s.file);
}
