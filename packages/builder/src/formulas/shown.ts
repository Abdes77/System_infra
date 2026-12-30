// Which record types and fields of the draft a list may offer this person. The draft holds the
// fields hidden from them too, so its names alone say nothing. What is published is judged by
// `config.resolved`; what it does not give is either hidden or only in the draft, and the server's
// own rule for the draft (`formulas.check`) tells the two apart, also for a field the draft moved,
// made again or calculates from another formula. What nothing proves is not offered.
import { useEffect, useMemo, useRef, useState } from 'react';
import { canPublish } from '../access.ts';
import { useBuilder } from '../context.tsx';
import { type TypeView, typesOf } from '../schema-editor/model.ts';
import { SYSTEM_NAMES } from './names.ts';
import { type FormulaTools, useFormulaTools } from './tools.tsx';

type Field = TypeView['fields'][number];
/** The part of a resolved configuration that is read here. */
interface Resolved {
  recordTypes: readonly {
    id: string;
    access: { read: { allow: boolean } };
    fields: readonly { id: string; unpublished?: true | undefined }[];
  }[];
}

export interface Shown {
  types: ReadonlySet<string>;
  fields: ReadonlySet<string>;
  /** Neither the published configuration nor the check said anything of the type. */
  failed?: true;
}

/** Fields asked about at once: with keys of 40 characters the text stays under its 4,000. */
const ASKED = 50;
/** What the check says of a name it knows and a formula may not read. */
const UNUSABLE = 'not_allowed_here';

/**
 * Which of `fields` the check knows on the type, or null when it does not know the type. The check
 * names one thing at a time, the first in the text: the fields before it are known, and those after
 * it are asked about again.
 */
export async function knownFields(
  check: FormulaTools['check'],
  typeId: string,
  fields: readonly Field[],
): Promise<Field[] | null> {
  const ask = async (part: readonly Field[]): Promise<Field[]> => {
    const starts: number[] = [];
    let formula = 'ISBLANK(id)';
    for (const { key } of part) {
      formula += ' OR ISBLANK(';
      starts.push(formula.length);
      formula += `${key})`;
    }
    const answer = await check({ typeId, formula, purpose: 'rule' });
    if (answer.ok) return [...part];
    const issue = answer.issues[0];
    const at = starts.indexOf(issue?.from ?? -1);
    if (at < 0 || !issue || !(issue.code === 'unknown_name' || issue.code === UNUSABLE)) return [];
    // A field the language cannot use, such as a file, is known all the same.
    const known = part.slice(0, issue.code === UNUSABLE ? at + 1 : at);
    return [...known, ...(await some(part.slice(at + 1)))];
  };
  const some = async (part: readonly Field[]) => (part.length > 0 ? ask(part) : []);
  try {
    const found = await ask(fields.slice(0, ASKED));
    for (let i = ASKED; i < fields.length; i += ASKED) {
      found.push(...(await ask(fields.slice(i, i + ASKED))));
    }
    return found;
  } catch {
    // No such type for this person, or no answer.
    return null;
  }
}

/**
 * The types a formula on `typeId` can read: with `cross` those that point to it, and two references
 * onward from each (the language walks no further).
 */
function reachedFrom(types: readonly TypeView[], typeId: string, cross: boolean): Set<string> {
  const reached = new Set([typeId]);
  if (!cross) return reached;
  const targets = (type: TypeView) =>
    type.fields.flatMap(({ body }) =>
      body.type === 'reference' && body.targetTypeId ? [body.targetTypeId] : [],
    );
  for (const type of types) if (targets(type).includes(typeId)) reached.add(type.id);
  for (let step = 0; step < 2; step += 1) {
    for (const type of types.filter((t) => reached.has(t.id))) {
      for (const target of targets(type)) reached.add(target);
    }
  }
  return reached;
}

export interface ShownInput {
  types: readonly TypeView[];
  typeId: string;
  cross: boolean;
  /** Further types whose own fields the list names, as the saved records of a workflow. */
  also?: readonly string[] | undefined;
  /** Whether a draft is open; without one there is nothing that is only in the draft. */
  open: boolean;
  resolved(): Promise<{ config: Resolved }>;
  /** Without it (no formula tools) only `previewed` can prove a field of the draft. */
  check?: FormulaTools['check'] | undefined;
  /**
   * The preview of a holder of `config.publish`: it marks the fields only the draft has. Such a
   * person is also offered the fields of a record type `resolved` does not know: that is one only
   * the draft has, or one hidden from them, whose names the draft in their browser holds anyway.
   */
  previewed?: (() => Promise<{ config: Resolved }>) | undefined;
}

/** What may be offered (see the head of the file); never rejects. */
export async function shownIn(input: ShownInput): Promise<Shown> {
  const { types, typeId, cross, also = [], open, check, previewed } = input;
  const readable = (config: Resolved) => config.recordTypes.filter((t) => t.access.read.allow);
  const answered = await input
    .resolved()
    .then(({ config }) => config)
    .catch(() => null);
  const published = answered && readable(answered);
  const shown = {
    types: new Set(published?.map((t) => t.id)),
    fields: new Set(published?.flatMap((t) => t.fields.map((f) => f.id))),
  };
  if (!open && published) return shown;
  if (check) {
    const reached = reachedFrom(types, typeId, cross);
    for (const id of also) reached.add(id);

    // One after the other: a workspace has only a few places at the database at a time.
    for (const type of types) {
      if (!reached.has(type.id)) continue;
      // The draft may calculate a field it shows, or its default, from one it hides: the server
      // then hides it too.
      const unsure = type.fields.filter(
        ({ id, body }) => !shown.fields.has(id) || body.computed || body.defaultValue,
      );
      if (unsure.length === 0 && shown.types.has(type.id)) continue;
      // Under the key of a system name the check would answer for that name.
      const asked = unsure.filter((f) => !SYSTEM_NAMES.some(([name]) => name === f.key));
      const known = await knownFields(check, type.id, asked);
      // Nothing answered: what is published stays, its names are no secret from this person.
      if (!known) continue;
      shown.types.add(type.id);
      for (const { id } of asked) shown.fields.delete(id);
      for (const { id } of known) shown.fields.add(id);
    }
  } else if (previewed) {
    const drawn = await previewed()
      .then(({ config }) => readable(config))
      .catch(() => []);
    for (const type of drawn) {
      for (const f of type.fields) if (f.unpublished) shown.fields.add(f.id);
    }
    for (const id of [typeId, ...also]) {
      if (!answered || answered.recordTypes.some((t) => t.id === id)) continue;
      shown.types.add(id);
      for (const f of types.find((t) => t.id === id)?.fields ?? []) shown.fields.add(f.id);
    }
  }
  const proven = [typeId, ...also].every((id) => id === '' || shown.types.has(id));
  return published || proven ? shown : { ...shown, failed: true };
}

export interface ShownTypes {
  /** The record types of the draft with only what the person may be offered; null: not known yet. */
  types: TypeView[] | null;
  /** Nothing answered: `types` then holds nothing of the type, which is not what the person may see. */
  failed: boolean;
  /** Asks again after a failure. */
  again(): void;
}

/**
 * What the person may be offered. It is asked when the list is first drawn and again when a type or
 * a field of the draft changes, and kept no longer than the list is there. A source without
 * `config.resolved` is the staff's: nothing is hidden from it. Without any record type (`''` and an
 * empty `also`) nothing is asked and nothing offered.
 */
export function useShown(typeId: string, cross: boolean, also: readonly string[] = []): ShownTypes {
  const { api, store, previewApi } = useBuilder();
  const tools = useFormulaTools();
  const { state } = store;
  const types = useMemo(() => typesOf(store.objects, new Set()), [store.objects]);
  const config = useMemo(() => api.config, [api]);
  const [shown, setShown] = useState<Shown | null>(null);
  const [round, setRound] = useState(0);

  const input: Omit<ShownInput, 'resolved'> = {
    types,
    typeId,
    cross,
    also,
    open: state?.open === true,
    check: tools?.check,
    previewed:
      previewApi && state && canPublish(state.grants)
        ? () => previewApi.config.resolved()
        : undefined,
  };
  const latest = useRef(input);
  latest.current = input;
  // What the answer depends on (`latest` holds the rest): a save of a page asks nothing.
  const nothing = typeId === '' && also.length === 0;
  const about = JSON.stringify([
    round,
    typeId,
    cross,
    also,
    state?.open,
    state?.baseVersion,
    tools !== null,
    types.map((t) => [
      t.id,
      t.fields.map(({ id, key, body }) => [
        id,
        key,
        body.type,
        body.targetTypeId,
        body.computed,
        body.defaultValue,
      ]),
    ]),
  ]);
  useEffect(() => {
    if (!config || nothing) return;
    let old = false;
    const now = latest.current;
    const ask = now.check;
    void shownIn({
      ...now,
      resolved: () => config.resolved(),
      // An answer nobody waits for is not asked for: there can be one question per hidden field.
      check: ask && (async (question) => (old ? Promise.reject(new Error('old')) : ask(question))),
    }).then((next) => {
      // What was shown before stays when the new question gets no answer.
      if (!old) setShown((held) => (next.failed && held && !held.failed ? held : next));
    });
    return () => {
      old = true;
    };
  }, [config, nothing, about]);

  const offered = useMemo(() => {
    if (!config) return types;
    if (nothing) return [];
    if (!shown) return null;
    return types
      .filter((t) => shown.types.has(t.id))
      .map((t) => ({ ...t, fields: t.fields.filter((f) => shown.fields.has(f.id)) }));
  }, [config, nothing, types, shown]);
  return {
    types: offered,
    failed: config !== undefined && !nothing && shown?.failed === true,
    again: () => setRound((n) => n + 1),
  };
}

/** Only the types of `useShown`, for a list that is a help and not the only way to a name. */
export const useShownTypes = (typeId: string, cross: boolean): TypeView[] | null =>
  useShown(typeId, cross).types;
