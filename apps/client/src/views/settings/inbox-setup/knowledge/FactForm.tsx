// The form of one fact (TUI18S11), and what the knowledge page reads: the categories with their
// words, what the AI always has, and the list query. A new fact sends what was entered; a change
// sends only the fields that were changed, so a save with nothing touched sends nothing (an update
// marks a website fact as edited). After a `CONFLICT` the fields nobody touched take what was just
// read, and the next save names that version. After an answer that got lost the list says whether
// the save went through; while it cannot be read, a field put back to what the form opened with
// counts as changed.
import { useTranslation } from '@erp/i18n';
import { type OwnCache, ownCache } from '@erp/runtime';
import { Checkbox, Input, Textarea } from '@erp/ui';
import { useRef, useState } from 'react';
import { api, errorCode, queryClient } from '../../../../api';
import { useConflict } from '../parts/conflict';
import { answerLost, refusalAt } from '../parts/error-text';
import { Field } from '../parts/field';
import { FormDrawer } from '../parts/form-drawer';
import { SELECT } from '../parts/looks';
import { readAgain } from '../parts/queries';
import { useSend } from '../parts/use-send';

export type Fact = Awaited<ReturnType<typeof api.knowledge.items.list>>['items'][number];
export type Category = Fact['category'];

/** Every category with its word, in the server's order (`KNOWLEDGE_CATEGORIES`). */
export const CATEGORY_WORDS = {
  services: 'knowledge.category.services',
  service_area: 'knowledge.category.service_area',
  hours: 'knowledge.category.hours',
  licenses: 'knowledge.category.licenses',
  warranties: 'knowledge.category.warranties',
  financing: 'knowledge.category.financing',
  team: 'knowledge.category.team',
  brands: 'knowledge.category.brands',
  reviews: 'knowledge.category.reviews',
  differentiators: 'knowledge.category.differentiators',
  pricing: 'knowledge.category.pricing',
  policies: 'knowledge.category.policies',
  faq: 'knowledge.category.faq',
  other: 'knowledge.category.other',
} as const satisfies Record<Category, string>;

export const CATEGORIES = Object.keys(CATEGORY_WORDS) as Category[];

/** The categories the AI always has (the server's `CORE_CATEGORIES`). */
export const BASIC: readonly Category[] = [
  'services',
  'service_area',
  'hours',
  'licenses',
  'warranties',
  'financing',
];
/** The most facts the AI always has (the server's `MAX_CORE_FACTS`). */
export const MAX_ALWAYS = 60;

export const FACTS_KEY = ['knowledge', 'items'] as const;

/** Every fact, the archived ones included. */
export const factsQuery = () => ({
  queryKey: FACTS_KEY,
  queryFn: () => api.knowledge.items.list({ includeArchived: true }),
});

/** Puts a fact the server just answered into the list; `cache` was taken before the call. */
export const putFact = (cache: OwnCache, fact: Fact) =>
  cache.setQueryData<{ items: Fact[] }>(FACTS_KEY, (list) =>
    list === undefined ? list : { items: [...list.items.filter((f) => f.id !== fact.id), fact] },
  );

interface Values {
  category: Category;
  title: string;
  content: string;
}

const valuesOf = (fact: Fact | undefined): Values => ({
  category: fact?.category ?? 'services',
  title: fact?.title ?? '',
  content: fact?.content ?? '',
});

const KEYS = ['category', 'title', 'content'] as const;

/** The facts as last read. */
export const listed = (): Fact[] =>
  queryClient.getQueryData<{ items: Fact[] }>(FACTS_KEY)?.items ?? [];

/** Reads the list again and rejects when it could not be read, also for want of a connection. */
async function readFacts(): Promise<void> {
  if (await readAgain(FACTS_KEY)) return;
  throw queryClient.getQueryState(FACTS_KEY)?.error ?? new Error('the facts could not be read');
}

/** Whether the server holds what was sent; it tidies the white space of a text. */
const holds = (fact: Fact, sent: Values): boolean => {
  const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();
  return KEYS.every((key) => tidy(fact[key]) === tidy(sent[key]));
};

const PATHS: ReadonlySet<string> = new Set(['category', 'title', 'content', 'pinned']);

export function FactForm({
  fact,
  readOnly,
  onSaved,
  onClose,
}: {
  /** The fact as it was when the form opened; absent for a new one. */
  fact?: Fact | undefined;
  readOnly: boolean;
  onSaved: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('channels');
  const [base, setBase] = useState(() => valuesOf(fact));
  const [values, setValues] = useState(base);
  const [version, setVersion] = useState(fact?.version ?? 0);
  const [pinned, setPinned] = useState(false);
  /** What was sent since `base` was read, without an answer and without the list read after it. */
  const [lost, setLost] = useState<Values[]>([]);
  /** The facts known before the first send without an answer: another one like it is that send's. */
  const before = useRef<ReadonlySet<string> | null>(null);
  const set = (change: Partial<Values>) => setValues((v) => ({ ...v, ...change }));
  const changes = (): Partial<Values> =>
    Object.fromEntries(
      KEYS.filter((key) => [base, ...lost].some((known) => values[key] !== known[key])).map(
        (key) => [key, values[key]],
      ),
    );
  /** Takes the fact as just read: a field somebody touched here keeps what was entered. */
  const rebase = (now: Fact, unanswered: Values[]) => {
    const read = valuesOf(now);
    const kept = <K extends keyof Values>(entered: Values, key: K): Values[K] =>
      [base, ...unanswered].some((known) => entered[key] !== known[key]) ? entered[key] : read[key];
    setValues((v) => ({
      category: kept(v, 'category'),
      title: kept(v, 'title'),
      content: kept(v, 'content'),
    }));
    setBase(read);
    setVersion(now.version);
    setLost([]);
  };
  const save = useSend({
    mutationFn: async () => {
      const cache = ownCache(queryClient);
      const known = before.current ?? new Set(listed().map((f) => f.id));
      const added = () =>
        listed().find((f) => !known.has(f.id) && f.pinned === pinned && holds(f, values));
      // The fact sent before may stand in the list by now: it is not added a second time.
      if (fact === undefined && lost.length > 0) {
        await readFacts();
        // Nor is it to be sent under the session of somebody who signed in meanwhile.
        if (!cache.mine()) throw new Error('somebody else signed in');
        const there = added();
        if (there) return there;
      }
      try {
        return await (fact === undefined
          ? api.knowledge.items.create({ ...values, ...(pinned ? { pinned } : {}) })
          : api.knowledge.items.update({ id: fact.id, expectedVersion: version, ...changes() }));
      } catch (error) {
        if (!answerLost(error) || !cache.mine()) throw error;
        const read = await readAgain(FACTS_KEY);
        const now = fact === undefined ? added() : listed().find((f) => f.id === fact.id);
        // It went through: the fact in the list is the answer that got lost.
        if (read && now && now.version !== version && holds(now, values)) return now;
        if (!read) {
          before.current = known;
          setLost((all) => [...all, values]);
        } else if (fact !== undefined && now) rebase(now, [...lost, values]);
        throw error;
      }
    },
    // An answer that comes after somebody else signed in is not theirs.
    onMutate: () => ownCache(queryClient),
    onSuccess: (saved, _input, cache) => {
      putFact(cache, saved);
    },
    // Gone in the meantime: the list behind the form is read again.
    onError: (error) => {
      if (errorCode(error) === 'NOT_FOUND') {
        void queryClient.invalidateQueries({ queryKey: FACTS_KEY });
      }
    },
  });
  const conflict = useConflict(save.error, async () => {
    await readFacts();
    const now = listed().find((f) => f.id === fact?.id);
    if (now !== undefined) rebase(now, lost);
  });

  return (
    <FormDrawer
      title={t(fact === undefined ? 'knowledge.form.addTitle' : 'knowledge.form.editTitle')}
      description={t(
        fact?.origin === 'website'
          ? 'knowledge.form.websiteHelp'
          : fact?.audience === 'internal'
            ? 'knowledge.form.internalHelp'
            : 'knowledge.form.help',
      )}
      submitLabel={t(fact === undefined ? 'knowledge.form.add' : 'knowledge.form.save')}
      working={save.working}
      readOnly={readOnly}
      error={save.error}
      shown={PATHS}
      conflict={conflict}
      // A change of category draws the fact elsewhere: its button is looked up when needed.
      returnFocus={
        fact === undefined
          ? undefined
          : {
              get current() {
                return document.querySelector<HTMLElement>(
                  `[data-fact="${fact.id}"] [data-action="edit"]`,
                );
              },
            }
      }
      onSubmit={() => {
        if (fact !== undefined && Object.keys(changes()).length === 0) onClose();
        else
          save.send(undefined, () => {
            onSaved();
            onClose();
          });
      }}
      onClose={onClose}
    >
      <Field label={t('knowledge.form.category')} refusal={refusalAt(save.error, 'category')}>
        {(control) => (
          <select
            {...control}
            className={SELECT}
            value={values.category}
            onChange={(event) => set({ category: event.target.value as Category })}
          >
            {CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {t(CATEGORY_WORDS[category])}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label={t('knowledge.form.title')} required refusal={refusalAt(save.error, 'title')}>
        {(control) => (
          <Input
            {...control}
            dir="auto"
            className="max-md:h-11"
            value={values.title}
            onChange={(event) => set({ title: event.target.value })}
          />
        )}
      </Field>
      <Field
        label={t('knowledge.form.content')}
        required
        refusal={refusalAt(save.error, 'content')}
      >
        {(control) => (
          <Textarea
            {...control}
            dir="auto"
            rows={6}
            value={values.content}
            onChange={(event) => set({ content: event.target.value })}
          />
        )}
      </Field>
      {fact === undefined ? (
        <Field
          label={t('knowledge.form.pinned')}
          help={t('knowledge.form.pinnedHelp')}
          refusal={refusalAt(save.error, 'pinned')}
        >
          {(control) => (
            <Checkbox
              {...control}
              checked={pinned}
              onCheckedChange={(checked) => setPinned(checked === true)}
            />
          )}
        </Field>
      ) : null}
    </FormDrawer>
  );
}
