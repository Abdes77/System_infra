// The case for `comments.fields`: what `read` answers for an entry of our app, for one that carries the id of
// the account, and for others. A field that is overlooked is cut off by the next write. The answers come from
// the stage (`fieldsSaid`), in the form of its network.
import type { PostForm } from '../rules.ts';
import { type FieldsEntry, must, type Stage } from './sending.ts';

const APP = '1001';
const other: FieldsEntry = { id: '1002', fields: ['feed'] };
const ours: FieldsEntry = { id: APP, fields: ['messages'] };

const isSame = (a: readonly string[], b: readonly string[]) =>
  [...new Set(a)].sort().join() === [...new Set(b)].sort().join();

export function keepsFields(stage: Stage, form: PostForm): void {
  const fields = stage.wire.comments?.fields;
  must(fields !== undefined, 'a wire without fields');
  const { account } = stage.plan(form);
  const read = (apps: readonly FieldsEntry[]) => {
    const answer = stage.fieldsSaid?.(apps);
    must(answer !== undefined, 'the stage has no fieldsSaid()');
    return fields.read(answer, APP, account);
  };
  const tells = (what: string, want: readonly string[], ...apps: FieldsEntry[]) => {
    const said = read(apps);
    must(said.ok && isSame(said.value, want), `${what}: ${JSON.stringify(said)}`);
    return said.value;
  };
  const isUnclear = (what: string, ...apps: FieldsEntry[]) => {
    const said = read(apps);
    must(!said.ok && said.error.class === 'unclear', `${what}: ${JSON.stringify(said)}`);
  };

  tells('our app', ['messages'], other, ours);
  isUnclear('our app without its fields', other, { id: APP, fields: null });
  for (const id of [account.externalId, account.parentExternalId]) {
    if (id === null) continue;
    const its: FieldsEntry = { id, fields: ['leadgen'] };
    const found = tells(`the id ${id} of the account`, ['leadgen'], other, its);
    const { url, body = '' } = fields.write(account, [...found, 'feed']);
    const sent = `${url} ${typeof body === 'string' ? body : new TextDecoder().decode(body)}`;
    for (const name of ['leadgen', 'feed']) {
      must(sent.includes(name), `the next write does not hold ${name}`);
    }
    const second: FieldsEntry = { id, fields: ['messages'] };
    tells(`two entries with the id ${id}`, ['leadgen', 'messages'], its, second);
    tells(`our app beside the id ${id}`, ['messages'], its, ours);
    isUnclear(`the id ${id} without fields`, { id, fields: null });
    isUnclear(`the id ${id} with an empty list`, { id, fields: [] });
    isUnclear(`the id ${id} once with fields and once without`, its, { id, fields: null });
  }
  tells('another app alone', [], other);
  tells('no entry', []);
  // A first connection must not wait for good.
  tells('our app with an empty list', [], other, { id: APP, fields: [] });
  tells('another app without its fields', [], { ...other, fields: null });
}
