// The tags of a field (design part 12, 2.12): the built-in ones as checkboxes, the others as a list
// with suggestions and a box for a new one, and what a change does to the roles whose rules name
// them. Without `access.tags` the tags are only read.

import { type LocalizedText, text, useTranslation } from '@erp/i18n';
import { BUILT_IN_TAGS, FIELD_TAGS_MAX } from '@erp/records/model';
import { Button, Input, Label } from '@erp/ui';
import { type RefObject, useEffect, useId, useRef, useState } from 'react';
import { ErrorList } from '../forms/parts.tsx';
import { useTagName } from '../roles-editor/TagRules.tsx';
import { type TagTouch, tagOf } from './model.ts';

export interface TagsEditorProps {
  tags: readonly string[];
  editable: boolean;
  computed: boolean;
  /** Its formula was taken out here: what came from the fields it read falls away with it. */
  uncomputed: boolean;
  /** The workspace's other tags. */
  suggestions: readonly string[];
  touches: readonly TagTouch[];
  /** The roles that see other fields again with this one, and those fields by name. */
  also: readonly { roleId: string; name: LocalizedText; fields: string }[];
  /** The whole group, which can be given the focus. */
  groupRef?: RefObject<HTMLFieldSetElement | null>;
  onChange(tags: string[]): void;
}

export function TagsEditor(props: TagsEditorProps) {
  const { tags, editable, computed, uncomputed, suggestions, touches, also, groupRef, onChange } =
    props;
  const { t, i18n } = useTranslation('builder');
  const base = useId();
  const [label, setLabel] = useState('');
  const [problem, setProblem] = useState<'bad' | 'full' | null>(null);
  const [added, setAdded] = useState<{ label: string; tag: string } | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const suggested = useRef<HTMLDivElement>(null);
  // Where the focus goes once the button of a removed tag or of an added suggestion is gone: the
  // button that took its place in that group, else the box.
  const focusAt = useRef<{ group: typeof list; at: number } | null>(null);
  const own = tags.filter((tag) => !(BUILT_IN_TAGS as readonly string[]).includes(tag));

  useEffect(() => {
    const to = focusAt.current;
    if (to === null) return;
    focusAt.current = null;
    const buttons = to.group.current?.querySelectorAll('button');
    const next = buttons?.[Math.min(to.at, buttons.length - 1)];
    if (next) next.focus();
    else box.current?.focus();
  });

  const nameOf = useTagName();
  // The name of a built-in tag typed as it stands on the screen is that tag, never a second one
  // beside it that looks the same and that no rule for the built-in one covers.
  const tagFor = (typed: string): string | undefined => {
    const name = typed.trim().toLocaleLowerCase(i18n.language);
    return (
      BUILT_IN_TAGS.find((tag) => nameOf(tag).toLocaleLowerCase(i18n.language) === name) ??
      tagOf(typed)
    );
  };
  const computedNote = computed ? (
    <p data-slot="tags-computed" className="m-0 text-xs text-muted-foreground">
      {t('data.tags.computed')}
    </p>
  ) : uncomputed ? (
    <p data-slot="tags-uncomputed" role="status" className="m-0 text-sm">
      {t('data.tags.uncomputed')}
    </p>
  ) : null;

  if (!editable) {
    if (tags.length === 0 && computedNote === null) return null;
    return (
      <div data-slot="field-tags" className="flex flex-col gap-1.5 text-sm">
        {tags.length > 0 ? (
          <p className="m-0">{t('data.tags.list', { tags: tags.map(nameOf).join(', ') })}</p>
        ) : null}
        {computedNote}
      </div>
    );
  }

  const add = (tag: string): boolean => {
    setAdded(null);
    if (!tags.includes(tag)) {
      if (tags.length >= FIELD_TAGS_MAX) {
        setProblem('full');
        return false;
      }
      onChange([...tags, tag]);
    }
    setProblem(null);
    return true;
  };
  const remove = (tag: string) => {
    setProblem(null);
    setAdded(null);
    onChange(tags.filter((x) => x !== tag));
  };
  const submit = () => {
    const typed = label.trim();
    if (typed === '') return;
    const tag = tagFor(typed);
    if (!tag) {
      setAdded(null);
      setProblem('bad');
      return;
    }
    if (!add(tag)) return;
    setAdded({ label: typed, tag });
    setLabel('');
  };
  const preview = label.trim() === '' ? undefined : tagFor(label);
  const tooMany = tags.length > FIELD_TAGS_MAX;
  const others = suggestions.filter((tag) => !tags.includes(tag));

  return (
    <fieldset
      ref={groupRef}
      tabIndex={-1}
      data-slot="field-tags"
      className="m-0 flex min-w-0 flex-col gap-2 rounded-md border p-3"
    >
      <legend className="px-1 text-sm font-medium">{t('data.tags.title')}</legend>
      <p className="m-0 text-xs text-muted-foreground">{t('data.tags.hint')}</p>
      {BUILT_IN_TAGS.map((tag) => (
        <div key={tag} className="flex flex-col">
          <label className="flex min-h-9 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={tags.includes(tag)}
              aria-describedby={`${base}-${tag}`}
              onChange={(e) => (e.target.checked ? void add(tag) : remove(tag))}
            />
            {nameOf(tag)}
          </label>
          <p id={`${base}-${tag}`} className="m-0 text-xs text-muted-foreground">
            {t(`data.tags.builtIn.${tag}.hint`)}
          </p>
        </div>
      ))}

      {own.length > 0 ? (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset inside this one would repeat its border and legend
        <div
          ref={list}
          role="group"
          aria-label={t('data.tags.own')}
          className="flex flex-wrap gap-2"
        >
          {own.map((tag, i) => (
            <Button
              key={tag}
              type="button"
              variant="secondary"
              aria-label={t('data.tags.remove', { tag })}
              onClick={() => {
                focusAt.current = { group: list, at: i };
                remove(tag);
              }}
            >
              {tag}
              <span aria-hidden="true">×</span>
            </Button>
          ))}
        </div>
      ) : null}

      {others.length > 0 ? (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset inside this one would repeat its border and legend
        <div
          ref={suggested}
          role="group"
          aria-label={t('data.tags.suggestions')}
          className="flex flex-wrap gap-2"
        >
          {others.map((tag, i) => (
            <Button
              key={tag}
              type="button"
              variant="outline"
              onClick={() => {
                if (add(tag)) focusAt.current = { group: suggested, at: i };
              }}
            >
              {t('data.tags.suggest', { tag })}
            </Button>
          ))}
        </div>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${base}-add`}>{t('data.tags.add')}</Label>
        <div className="flex items-center gap-2">
          <Input
            id={`${base}-add`}
            ref={box}
            value={label}
            aria-invalid={problem === 'bad' || undefined}
            aria-describedby={`${base}-preview ${base}-problem`}
            onChange={(e) => {
              setLabel(e.target.value);
              setProblem(null);
              setAdded(null);
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              submit();
            }}
          />
          <Button type="button" variant="outline" onClick={submit}>
            {t('data.tags.addButton')}
          </Button>
        </div>
        <p
          id={`${base}-preview`}
          data-slot="tag-preview"
          role="status"
          className="m-0 text-xs text-muted-foreground"
        >
          {preview
            ? t('data.tags.preview', { label: label.trim(), tag: preview })
            : added
              ? t('data.tags.added', added)
              : ''}
        </p>
        <ErrorList
          id={`${base}-problem`}
          errors={[
            ...(tooMany ? [t('data.issue.tags', { max: FIELD_TAGS_MAX })] : []),
            // "Full" is said by the line above already; a name that cannot be a tag is not.
            ...(problem && !(tooMany && problem === 'full')
              ? [t(`data.tags.${problem}`, { max: FIELD_TAGS_MAX })]
              : []),
          ]}
        />
      </div>

      {computedNote}
      <div data-slot="tag-touches" role="status" className="flex flex-col gap-1.5 text-sm">
        {touches.map((x) => (
          <p key={x.roleId} className="m-0">
            {t(`data.tags.touch.${x.effect}`, {
              role: text(x.name, i18n.language) || t('data.tags.aRole'),
            })}
          </p>
        ))}
        {also.map((x) => (
          <p key={`${x.roleId}-also`} className="m-0">
            {t('data.tags.touch.also', {
              role: text(x.name, i18n.language) || t('data.tags.aRole'),
              fields: x.fields,
            })}
          </p>
        ))}
      </div>
    </fieldset>
  );
}
