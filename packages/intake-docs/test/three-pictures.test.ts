// @vitest-environment node
// One page with three long pictures is drawn within the 5 s of a page. Alone it takes about 1.2 s;
// in pictures.test.ts it came near 5 s (4 to 5 s) while the longest files of the package ran beside
// it. Vitest gives this file to one worker, and because it is small and short it comes behind those
// (`SlowFirstSequencer`, vitest.config.ts). Nothing else belongs in here.
import { expect, it } from 'vitest';
import { DOC_LIMITS } from '../src/limits.ts';
import { drawPage } from '../src/pictures/draw.ts';
import { expectLong, longPictures } from './long-pictures.ts';
import { nodeRunner } from './node-runner.ts';
import { look } from './pixels.ts';

/** docs/DECISIONS.md, "Tests that start an entry": the machine may be slow to start a process. */
const SPAWN_TIMEOUT = 70_000;

it(
  'three pictures that are made smaller, beside each other on one page, are drawn in its time',
  async () => {
    const bytes = longPictures().onOnePage;
    // `drawPage` takes no limits: it has those of the package, and rejects with `time` over them.
    expect(DOC_LIMITS.maxPageMs).toBe(5_000);
    const start = performance.now();
    const page = await drawPage({ bytes, page: 1 }, nodeRunner());
    console.log(`Speed three pictures: ${Math.round(performance.now() - start)} ms with the start`);
    const pixels = look(page.jpeg);
    for (const i of [0, 1, 2]) expectLong(pixels, i);
  },
  SPAWN_TIMEOUT,
);
