// Draft operations with the settings of new workflow steps (`withNewSteps`): judged one after the other.
import { describe, expect, it } from 'vitest';
import type { ConfigObject, DraftOp } from '../src/index.ts';
import { hasNewSteps, withNewSteps } from '../src/index.ts';

const W = '00000000-0000-4000-8000-0000000000a1';
const S = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const body = (...steps: object[]) => ({ name: { en: 'W' }, steps }) as never;
const mail = (n: number, over: object = {}) => ({ id: S(n), type: 'email', ...over });
const off = { sendToUnconfirmed: false };
const stored = (b: never) => [{ id: W, kind: 'workflow', key: 'x_w', rev: 1, body: b }] as never;
const add = (b: never): DraftOp => ({
  op: 'add',
  object: { id: W, kind: 'workflow', key: 'x_w', body: b },
});
const update = (b: never): DraftOp => ({ op: 'update', id: W, body: b });

describe('withNewSteps', () => {
  it('a new workflow and a new step are off, a stored step stays as it is', () => {
    expect(withNewSteps([add(body(mail(1)))], [])).toEqual([add(body(mail(1, off)))]);
    expect(withNewSteps([update(body(mail(1), mail(2)))], stored(body(mail(1))))).toEqual([
      update(body(mail(1), mail(2, off))),
    ]);
  });

  it('judges an operation by what the ones before it made', () => {
    expect(withNewSteps([add(body(mail(1))), update(body(mail(1)))], [])).toEqual([
      add(body(mail(1, off))),
      update(body(mail(1, off))),
    ]);
  });

  it('a step taken out and put back stays as it was, in one call or two; restored ones too', () => {
    const was = stored(body(mail(1)));
    const back = add(body(mail(1), mail(2)));
    expect(withNewSteps([{ op: 'remove', id: W }, back], was, was)[1]).toEqual(
      add(body(mail(1), mail(2, off))),
    );
    // The draft holds the workflow without the step, the published one has it.
    expect(withNewSteps([update(body(mail(1)))], stored(body()), was)).toEqual([
      update(body(mail(1))),
    ]);
    // Removed in the draft and restored from below it, with a step more.
    expect(
      withNewSteps([{ op: 'restore', id: W }, update(body(mail(1), mail(2)))], [], was)[1],
    ).toEqual(update(body(mail(1), mail(2, off))));
  });

  it('leaves everything else alone', () => {
    const ops = [
      { op: 'remove', id: W },
      { op: 'update', id: S(9), body: { steps: [mail(1)] } },
      { op: 'add', object: { id: S(8), kind: 'page', key: 'x_p', body: { steps: [mail(1)] } } },
    ] as unknown as DraftOp[];
    expect(withNewSteps(ops, [] as ConfigObject[])).toEqual(ops);
    expect(hasNewSteps([{ op: 'remove', id: W }, update(body(mail(1, off)))])).toBe(false);
    expect(hasNewSteps([update(body(mail(1)))])).toBe(true);
    expect(hasNewSteps([{ op: 'add' }, { op: 'update' }] as never)).toBe(false);
  });
});
