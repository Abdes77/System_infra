// The check of a publish (track TIMPL1; docs/design/part-40-changes.md L3 to L6): one pure
// function over what the offer holds, the template and what staff confirm. A refusal says where and
// a code, never a text of the offer. Nothing gets into a profile that did not pass here.
import type { ConfigDoc, FieldBody, LiveObject, RecordTypeBody } from '@erp/config';
import {
  headerIssue,
  headerSchema,
  type LearnedBody,
  readLearnedBody,
  unfamiliarHeaders,
} from '@erp/server';

export interface PublishIssue {
  path: string;
  code: string;
}

/** A template and the document of its newest published version, never of a draft. */
export interface PublishedTemplate {
  key: string;
  doc: ConfigDoc;
}

export interface PublishToCheck {
  /** The offer's row as stored: its text is not trusted. */
  offer: { body: unknown; signatures: readonly string[]; unfamiliar: readonly string[] };
  /** The published template of the key the body names; null when there is none. */
  template: PublishedTemplate | null;
  /** The headers staff confirm as names of columns. */
  confirmHeaders: readonly string[];
}

export type PublishCheck = { ok: true; body: LearnedBody } | { ok: false; issues: PublishIssue[] };

const live = ({ objects }: ConfigDoc): LiveObject[] =>
  objects.filter((object): object is LiveObject => object.removed !== true);

/** The live types of a template by key, each with the keys of its live fields. */
function typesOf(doc: ConfigDoc): Map<string, Set<string>> {
  const objects = live(doc);
  return new Map(
    objects
      .filter(({ kind }) => kind === 'record_type')
      .map((type) => [
        type.key,
        new Set(
          objects
            .filter(({ kind, body }) => kind === 'field' && (body as FieldBody).typeId === type.id)
            .map(({ key }) => key),
        ),
      ]),
  );
}

/** The words a template makes familiar: the keys of its types and fields, and their labels in every language. */
export function templateWords(doc: ConfigDoc): string[] {
  return live(doc).flatMap(({ kind, key, body }) => {
    if (kind === 'field') return [key, ...Object.values((body as FieldBody).name)];
    if (kind !== 'record_type') return [];
    const { name, pluralName } = body as RecordTypeBody;
    return [key, ...Object.values(name), ...Object.values(pluralName)];
  });
}

/**
 * Why an entry of the offer's own list is neither shown nor published, or null. A good server sends
 * the headers as the body holds them; anything else could look like another word on the screen.
 */
export function listedIssue(header: string): string | null {
  return headerIssue(header) ?? (headerSchema.safeParse(header).success ? null : 'not_normalized');
}

/**
 * The headers staff must confirm, each once and sorted: the offer's own list joined with the
 * unfamiliar ones of its body, so that nothing rests on what a workspace's server sent.
 */
export function headersToConfirm(
  offered: readonly string[],
  body: LearnedBody | null,
  doc: ConfigDoc | null,
): string[] {
  const found = body ? unfamiliarHeaders(body, doc ? templateWords(doc) : []) : [];
  return [...new Set([...offered, ...found])].sort();
}

/** Every key of a body that is no type of the template, or no live field of that type. */
function unknownKeys({ tables }: LearnedBody, doc: ConfigDoc): PublishIssue[] {
  const types = typesOf(doc);
  return tables.flatMap(({ typeKey, match, fields }, t) => {
    const at = `body.tables.${t}`;
    const known = types.get(typeKey);
    if (!known) return [{ path: `${at}.typeKey`, code: 'unknown_type' }];
    const named: [string, string][] = [
      ...(match.by === 'field'
        ? [
            [`${at}.match.fieldKey`, match.fieldKey] as [string, string],
            ...(match.also ?? []).map((key, a): [string, string] => [`${at}.match.also.${a}`, key]),
          ]
        : []),
      ...fields.map(({ fieldKey }, f): [string, string] => [
        `${at}.fields.${f}.fieldKey`,
        fieldKey,
      ]),
    ];
    return named
      .filter(([, key]) => !known.has(key))
      .map(([path]) => ({ path, code: 'unknown_field' }));
  });
}

/** Whether `all` holds something that `some` has not. */
const lacks = (some: ReadonlySet<string>, all: ReadonlySet<string>): boolean =>
  [...all].some((text) => !some.has(text));

/** The parsed body of an offer that may be published now, or the issues of the first check that fails. */
export function checkPublish({ offer, template, confirmHeaders }: PublishToCheck): PublishCheck {
  const refused = (issues: PublishIssue[]): PublishCheck => ({ ok: false, issues });

  const read = readLearnedBody(offer.body);
  if (!read.ok) {
    return refused(
      read.issues.map(({ path, code }) => ({ path: path ? `body.${path}` : 'body', code })),
    );
  }
  const { body } = read;

  if (template === null || template.key !== body.template) {
    return refused([{ path: 'body.template', code: 'unknown_template' }]);
  }
  const unknown = unknownKeys(body, template.doc);
  if (unknown.length > 0) return refused(unknown);

  const ofRow = new Set(offer.signatures);
  const ofBody = new Set(body.tables.map(({ signature }) => signature));
  if (lacks(ofRow, ofBody) || lacks(ofBody, ofRow)) {
    return refused([{ path: 'signatures', code: 'signatures_differ' }]);
  }

  const data = offer.unfamiliar.flatMap((header, h) => {
    const code = listedIssue(header);
    return code === null ? [] : [{ path: `unfamiliar.${h}`, code }];
  });
  if (data.length > 0) return refused(data);

  const wanted = new Set(headersToConfirm(offer.unfamiliar, body, template.doc));
  const confirmed = new Set(confirmHeaders);
  const issues: PublishIssue[] = [];
  if (lacks(confirmed, wanted)) {
    issues.push({ path: 'confirmHeaders', code: 'header_not_confirmed' });
  }
  if (lacks(wanted, confirmed)) {
    issues.push({ path: 'confirmHeaders', code: 'header_not_in_offer' });
  }
  return issues.length > 0 ? refused(issues) : { ok: true, body };
}
