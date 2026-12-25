// A process of its own for `page-fields-lock.test.ts`: a writer of a Page's webhook fields, or a
// holder of the lock that never lets go. The Page is the stand-in in the test's process, reached
// through messages. Arguments: the role this process connects as (`client` or `admin`).
import { type DbRole, setDbRole } from '@erp/db';
import { pageFieldsLockTimed, withPageFieldsLock } from '../src/page-fields-lock.ts';

/** What the test tells this process. */
export type ToChild =
  | { do: 'add'; pageId: string; field: string; locked: boolean }
  | { do: 'hold'; pageId: string; holdMs?: number }
  | { do: 'answer'; fields: string[] };

/** What this process tells the test. */
export type FromChild =
  | { say: 'ready' | 'read' | 'held' | 'added' }
  | { say: 'write'; fields: string[] }
  | { say: 'failed'; why: string };

const say = (message: FromChild): void => {
  process.send?.(message);
};

let answered: (fields: string[]) => void = () => {};
/** One request to the Page: the list as it is after it. */
const ask = (message: FromChild): Promise<string[]> =>
  new Promise((resolve) => {
    answered = resolve;
    say(message);
  });

async function add(field: string, confirm: () => Promise<void>): Promise<void> {
  const fields = await ask({ say: 'read' });
  await confirm();
  await ask({ say: 'write', fields: [...fields, field] });
}

async function obey(message: ToChild): Promise<void> {
  if (message.do === 'answer') return answered(message.fields);
  if (message.do === 'hold') {
    await pageFieldsLockTimed(
      message.pageId,
      () => {
        say({ say: 'held' });
        return new Promise<never>(() => {});
      },
      { holdMs: message.holdMs },
    );
    return;
  }
  if (message.locked) {
    const done = await withPageFieldsLock(message.pageId, (held) =>
      add(message.field, () => held.confirm()),
    );
    if (!done.got) throw new Error(done.why);
  } else {
    await add(message.field, async () => {});
  }
  say({ say: 'added' });
}

setDbRole(process.argv[2] as DbRole);
process.on('message', (message: ToChild) => {
  obey(message).catch((error) => say({ say: 'failed', why: String(error) }));
});
process.on('disconnect', () => process.exit(0));
say({ say: 'ready' });
