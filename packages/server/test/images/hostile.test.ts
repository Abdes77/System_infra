// KPI "Hostile pictures" (Q45.1804): 500 damaged, huge and disguised files, and each gets an answer: no
// exception, no dead process, under 10 s, at most 512 MB more memory. Small files go through a maker
// four at once in one process, those that promise or cost much through a process of their own each.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { type ChildRun, readWebp, runAll, webpChunks } from './files.ts';
import { type HostileFile, hostileFiles, PLANTED } from './hostile-files.ts';

const SEED = 18;
const TABLE = {
  cut: 60,
  flipped: 180,
  lying: 60,
  huge: 40,
  slow: 30,
  disguised: 80,
  metadata: 40,
  edges: 10,
};
const MB = 512;
const MS = 10_000;
const AT_ONCE = 4;
/** What may be in a file that comes out: the canvas, the transparency and the pixels. */
const PARTS = new Set(['VP8X', 'ALPH', 'VP8 ', 'VP8L']);

const hashOf = (files: HostileFile[]): string => {
  const hash = createHash('sha256');
  for (const { name, expect: wanted, bytes } of files)
    hash.update(`${name}|${wanted}|`).update(bytes);
  return hash.digest('hex');
};

describe('the 500 files', () => {
  const files = hostileFiles(SEED);

  it('are as many of each family as the table says, and the same for the same seed', () => {
    const counts: Record<string, number> = {};
    for (const { family } of files) counts[family] = (counts[family] ?? 0) + 1;
    expect(counts).toEqual(TABLE);
    expect(files).toHaveLength(500);
    expect(new Set(files.map((f) => f.name)).size).toBe(500);
    expect(hashOf(hostileFiles(SEED))).toBe(hashOf(files));
    expect(hashOf(hostileFiles(SEED + 1))).not.toBe(hashOf(files));
  });

  it('each get an answer in time and memory, and nothing foreign comes out', {
    timeout: 180_000,
  }, async () => {
    const wrong: string[] = [];
    let exceptions = 0;
    let slowest = 0;
    let most = 0;
    let made = 0;
    let cleaned = 0;

    const judge = async (list: HostileFile[], run: ChildRun): Promise<void> => {
      const died = run.code !== 0;
      // Four at once share this number: none of them added more.
      if (!died) most = Math.max(most, run.added ?? Number.POSITIVE_INFINITY);
      const where = list.length > 1 ? 'the small files' : list[0]?.name;
      if (died) wrong.push(`${where}: the process ended with ${run.code}`);
      else if (!((run.added ?? Number.POSITIVE_INFINITY) <= MB))
        wrong.push(`${where}: ${run.added} MB`);
      if (!died && !run.ordinary) wrong.push(`${where}: no ordinary picture afterwards`);
      const answers = new Map(run.answers.map((answer) => [answer.at, answer]));
      for (const [i, file] of list.entries()) {
        const answer = answers.get(i);
        const bad = (what: string) => wrong.push(`${file.name}: ${what}`);
        if (!answer || answer.thrown || (died && list.length === 1)) {
          exceptions += 1;
          bad(answer?.thrown ?? 'no answer');
          continue;
        }
        slowest = Math.max(slowest, answer.ms);
        if (answer.ms >= MS) bad(`${answer.ms} ms`);
        if (answer.error !== undefined) {
          if (!/^picture_[a-z]+$/.test(answer.error)) bad(answer.error);
          if (answer.error === 'picture_busy') bad('it was not even tried');
          continue;
        }
        if (file.expect === 'error') bad('a picture, where any is wrong');
        if (!answer.files?.length) bad('neither a picture nor an error');
        made += 1;
        if (Buffer.from(file.bytes).includes(PLANTED)) cleaned += 1;
        for (const { width, bytes } of answer.files ?? []) {
          const names = webpChunks(bytes);
          if (!names.every((name) => PARTS.has(name))) bad(`comes out with ${names}`);
          for (const text of [PLANTED, '<script', '<svg', 'run.html', 'Exif']) {
            if (Buffer.from(bytes).includes(text)) bad(`${text} is in what comes out`);
          }
          if (list.length > 1 && (await readWebp(bytes)).width !== width) bad('a wrong width');
        }
      }
    };

    const alone = files.filter((f) => f.family === 'slow' || f.family === 'huge');
    const small = files.filter((f) => !alone.includes(f));
    const bytesOf = (list: HostileFile[]) => list.map((f) => f.bytes);
    await judge(small, await runAll('small', bytesOf(small), [48, 16], AT_ONCE));

    // The slow ones first: some take all their time, and the others fill it.
    const queue = [...alone].sort(
      (a, b) => Number(a.family === 'huge') - Number(b.family === 'huge'),
    );
    await Promise.all(
      Array.from({ length: AT_ONCE }, async (_, lane) => {
        for (let file = queue.shift(); file; file = queue.shift()) {
          const widths = file.family === 'huge' ? [400] : [800, 48];
          await judge([file], await runAll(`alone-${lane}`, [file.bytes], widths));
        }
      }),
    );

    // Not console.log: the runner hides what a passing test prints there.
    process.stdout.write(
      `Hostile pictures: ${files.length} files, ${exceptions} exceptions, slowest ${slowest} ms, most memory added ${most} MB\n`,
    );
    expect(wrong).toEqual([]);
    expect(exceptions).toBe(0);
    // Many get as far as a picture, also of those that carry something: the tests above did look.
    expect(made).toBeGreaterThan(150);
    expect(cleaned).toBeGreaterThan(40);
  });
});
