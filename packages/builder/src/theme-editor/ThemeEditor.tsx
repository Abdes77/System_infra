// The theme editor: the app's name and short name, the primary and the accent colour, the logo and
// the app icon. The theme is one configuration object, so a change is one `draftApply` of the
// whole theme (an update of the theme the stack has, else the addition of the one theme it never
// had twice), and it shows in the preview, goes live with a publish and comes back with a
// rollback like every other change. A text that is not valid yet stays on screen and is not sent;
// it blocks the publish until it is valid or gone.
import type { ThemeBody } from '@erp/config';
import { newId } from '@erp/db/id';
import { useTranslation } from '@erp/i18n';
import { Button, Input, Label } from '@erp/ui';
import { type ChangeEvent, useCallback, useEffect, useId, useRef, useState } from 'react';
import { useBuilder, useKeyPrefix } from '../context.tsx';
import { describeError } from '../store.ts';
import {
  APP_NAME_MAX,
  type ColorMember,
  colorCheck,
  colorProblem,
  FILE_MAX_BYTES,
  ICON_SIDES,
  IMAGE_TYPES,
  iconProblem,
  iconsFrom,
  logoProblem,
  SHORT_NAME_MAX,
  setColor,
  setIcons,
  setLogo,
  setText,
  type TextMember,
  textProblem,
  themeKey,
  themeOf,
  themeOps,
  toBase64,
} from './model.ts';

/** What the editor needs of the browser to read and draw an image; tests give their own. */
export interface ImageTools {
  /** The bytes of a file. */
  read(file: File): Promise<Uint8Array>;
  /** The pixel size of an image file. */
  measure(file: File): Promise<{ width: number; height: number }>;
  /** The image drawn on a square canvas of `side` pixels, as a PNG. */
  render(file: File, side: number): Promise<Uint8Array>;
}

export const browserImageTools: ImageTools = {
  async read(file) {
    return new Uint8Array(await file.arrayBuffer());
  },
  async measure(file) {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  },
  async render(file, side) {
    const bitmap = await createImageBitmap(file);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = side;
      canvas.height = side;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('no canvas');
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, 0, 0, side, side);
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no image'))), 'image/png'),
      );
      return new Uint8Array(await blob.arrayBuffer());
    } finally {
      bitmap.close();
    }
  },
};

/** A body as text with its members in a fixed order, to tell whether two are the same. */
const canon = (body: ThemeBody): string =>
  JSON.stringify(body, (_key, value: unknown) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : value,
  );

type Fields = Record<TextMember | ColorMember, string>;

const fieldsOf = (body: ThemeBody): Fields => ({
  appName: body.appName ?? '',
  shortName: body.shortName ?? '',
  primary: body.colors?.primary ?? '',
  accent: body.colors?.accent ?? '',
});

/**
 * The theme as it is on screen, and the way to change it. A change shows at once and goes to the
 * draft in order; what the draft refuses is shown as the draft has it. The id of a theme this
 * editor added is kept, so a second change before the draft answers updates it instead of adding
 * a second one.
 */
function useThemeDraft() {
  const { store } = useBuilder();
  const { setInvalid } = store;
  const prefix = useKeyPrefix();
  const theme = themeOf(store.objects);
  const [body, setBody] = useState<ThemeBody>(theme?.body ?? {});
  const [fields, setFields] = useState<Fields>(() => fieldsOf(theme?.body ?? {}));
  const [refused, setRefused] = useState(0);
  const bodyRef = useRef(body);
  const sent = useRef(canon(theme?.body ?? {}));
  const inflight = useRef(0);
  const added = useRef<string | undefined>(undefined);
  const latest = useRef(theme);
  latest.current = theme;
  const causes = useRef(new Set<string>());

  const reset = useCallback(
    (next: ThemeBody) => {
      bodyRef.current = next;
      setBody(next);
      setFields(fieldsOf(next));
      for (const cause of causes.current) setInvalid(cause, false);
      causes.current.clear();
    },
    [setInvalid],
  );

  // A theme that arrives from the draft and is not what was sent last replaces the screen's,
  // unless a send is still on its way.
  const incoming = canon(theme?.body ?? {});
  useEffect(() => {
    if (inflight.current > 0) return;
    // Nothing is on its way, so the draft is the whole truth: a theme this editor added and the
    // draft no longer has (a discard, a reload) is gone, and the next change adds one again.
    if (!latest.current) added.current = undefined;
    if (incoming !== sent.current) {
      sent.current = incoming;
      reset(JSON.parse(incoming) as ThemeBody);
    }
  }, [incoming, reset]);
  // A send the draft refused: show the draft as it is.
  useEffect(() => {
    if (refused === 0) return;
    // The draft was read again after the refusal: an added theme it does not have is gone.
    if (!latest.current) added.current = undefined;
    const now = latest.current?.body ?? {};
    sent.current = canon(now);
    reset(now);
  }, [refused, reset]);
  // Leaving the section drops what was half typed, so it must not block the publish any more.
  useEffect(
    () => () => {
      for (const cause of causes.current) setInvalid(cause, false);
      causes.current.clear();
    },
    [setInvalid],
  );

  /** Sets the theme to `next` in the draft. */
  const change = useCallback(
    (next: ThemeBody) => {
      bodyRef.current = next;
      setBody(next);
      sent.current = canon(next);
      const existing = latest.current ?? (added.current ? { id: added.current } : undefined);
      const id = existing?.id ?? newId();
      const taken = new Set(store.objects.flatMap((o) => (o.kind === 'theme' ? [o.key] : [])));
      if (!existing) added.current = id;
      inflight.current += 1;
      void store
        .applyOps(themeOps(existing, { id, key: themeKey(id, taken, prefix) }, next))
        .then((ok) => {
          inflight.current -= 1;
          if (!ok) {
            if (!existing && added.current === id) added.current = undefined;
            if (inflight.current === 0) setRefused((n) => n + 1);
          }
        });
    },
    [store, prefix],
  );

  /** Marks a text as invalid (and so held back from the draft) or valid. */
  const mark = useCallback(
    (cause: string, invalid: boolean) => {
      if (invalid) causes.current.add(cause);
      else causes.current.delete(cause);
      setInvalid(cause, invalid);
    },
    [setInvalid],
  );

  return { body, bodyRef, fields, setFields, change, mark };
}

export function ThemeEditor({ tools = browserImageTools }: { tools?: ImageTools }) {
  const { t } = useTranslation('builder');
  const { api } = useBuilder();
  const { body, bodyRef, fields, setFields, change, mark } = useThemeDraft();
  const base = useId();
  const [busy, setBusy] = useState<'logo' | 'icon' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const editText = (member: TextMember, value: string) => {
    setFields((f) => ({ ...f, [member]: value }));
    const bad = textProblem(member, value) !== null;
    mark(`theme:${member}`, bad);
    if (!bad) change(setText(bodyRef.current, member, value));
  };
  const editColor = (member: ColorMember, value: string) => {
    setFields((f) => ({ ...f, [member]: value }));
    const bad = colorProblem(value) !== null;
    mark(`theme:${member}`, bad);
    if (!bad) change(setColor(bodyRef.current, member, value));
  };

  const upload = async (
    purpose: 'logo' | 'icon192' | 'icon512' | 'iconMaskable512',
    file: Pick<File, 'type'>,
    bytes: Uint8Array,
  ): Promise<string> =>
    (
      await api.builder.themeUpload({
        purpose,
        contentType: file.type,
        data: toBase64(bytes),
      })
    ).fileId;

  const chooseLogo = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setProblem(null);
    const bad = logoProblem(file);
    if (bad) return setProblem(t(bad === 'type' ? 'theme.fileType' : 'theme.fileSize'));
    setBusy('logo');
    try {
      const fileId = await upload('logo', file, await tools.read(file));
      change(setLogo(bodyRef.current, fileId));
    } catch (e) {
      setProblem(t('theme.uploadFailed', { detail: describeError(e) }));
    } finally {
      setBusy(null);
    }
  };

  const chooseIcon = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setProblem(null);
    // Everything is checked and drawn before the first upload.
    if (!IMAGE_TYPES.includes(file.type)) return setProblem(t('theme.fileType'));
    setBusy('icon');
    try {
      let size: { width: number; height: number };
      try {
        size = await tools.measure(file);
      } catch {
        return setProblem(t('theme.unreadable'));
      }
      const notOk = iconProblem(size);
      if (notOk) return setProblem(t(`theme.${notOk}`));
      let small: Uint8Array;
      let large: Uint8Array;
      try {
        [small, large] = (await Promise.all(
          ICON_SIDES.map((side) => tools.render(file, side)),
        )) as [Uint8Array, Uint8Array];
      } catch {
        return setProblem(t('theme.unreadable'));
      }
      // The server takes no file over 512 kB: a PNG drawn that large is refused here, not half
      // uploaded.
      if (small.byteLength > FILE_MAX_BYTES || large.byteLength > FILE_MAX_BYTES) {
        return setProblem(t('theme.iconTooLarge'));
      }
      const png = { type: 'image/png' };
      // The three files first, the theme after: when one upload fails, `icons` is not written.
      try {
        const [s192, s512, maskable512] = await Promise.all([
          upload('icon192', png, small),
          upload('icon512', png, large),
          upload('iconMaskable512', png, large),
        ]);
        change(setIcons(bodyRef.current, iconsFrom({ s192, s512, maskable512 })));
      } catch (e) {
        setProblem(t('theme.uploadFailed', { detail: describeError(e) }));
      }
    } finally {
      setBusy(null);
    }
  };

  const nameShown = fields.appName === '' ? t('theme.nameFallback') : fields.appName;
  const shortShown =
    fields.shortName !== '' ? fields.shortName : fields.appName || t('theme.shortFallback');

  const textField = (
    member: TextMember,
    label: string,
    hint: string,
    shows: string,
    max: number,
  ) => {
    const bad = textProblem(member, fields[member]);
    const id = `${base}-${member}`;
    return (
      <div data-slot={`theme-${member}`} className="flex flex-col gap-1.5">
        <Label htmlFor={id}>{label}</Label>
        <Input
          id={id}
          value={fields[member]}
          aria-invalid={bad !== null}
          aria-describedby={`${id}-hint${bad ? ` ${id}-error` : ''}`}
          onChange={(e) => editText(member, e.target.value)}
        />
        <span id={`${id}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </span>
        <span data-slot="theme-shows" className="text-sm">
          {shows}
        </span>
        {bad ? (
          <p id={`${id}-error`} role="alert" className="m-0 text-sm text-destructive">
            {bad === 'blank' ? t('theme.blank') : t('theme.tooLong', { max })}
          </p>
        ) : null}
      </div>
    );
  };

  const colorField = (member: ColorMember, label: string) => {
    const value = fields[member];
    const bad = colorProblem(value);
    const check = bad === null && value !== '' ? colorCheck(value) : undefined;
    const id = `${base}-${member}`;
    return (
      <div data-slot={`theme-${member}`} className="flex flex-col gap-1.5">
        <Label htmlFor={`${id}-text`}>{label}</Label>
        <div className="flex items-center gap-2">
          <input
            type="color"
            aria-label={t('theme.picker', { label })}
            value={bad === null && value !== '' ? value.toLowerCase() : '#000000'}
            onChange={(e) => editColor(member, e.target.value)}
            className="h-9 w-12 shrink-0 cursor-pointer rounded-md border border-input bg-transparent p-1"
          />
          <Input
            id={`${id}-text`}
            value={value}
            inputMode="text"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={bad !== null}
            aria-describedby={`${id}-hint${bad ? ` ${id}-error` : ''}`}
            onChange={(e) => editColor(member, e.target.value)}
            className="max-w-40"
          />
        </div>
        <span id={`${id}-hint`} className="text-sm text-muted-foreground">
          {t('theme.colorHint')}
        </span>
        {bad ? (
          <p id={`${id}-error`} role="alert" className="m-0 text-sm text-destructive">
            {t('theme.colorFormat')}
          </p>
        ) : null}
        {check ? (
          <div data-slot="theme-contrast" data-low={check.low} className="flex flex-col gap-1">
            <span
              data-slot="theme-sample"
              aria-hidden="true"
              className="inline-flex w-fit rounded-md border px-3 py-1.5 text-sm font-medium"
              style={{ backgroundColor: value.toLowerCase(), color: check.text }}
            >
              {t('theme.sample')}
            </span>
            <span data-slot="theme-ratio" className="text-sm">
              {t('theme.contrast', { text: check.text, ratio: check.ratio.toFixed(2) })}
            </span>
            {check.low ? (
              <span data-slot="theme-warning" className="text-sm font-medium text-destructive">
                {t('theme.contrastLow')}
              </span>
            ) : (
              <span className="text-sm text-muted-foreground">{t('theme.contrastOk')}</span>
            )}
          </div>
        ) : null}
      </div>
    );
  };

  const logoId = body.logoFileId;
  const icon192 = body.icons?.s192;
  return (
    <div data-slot="theme-editor" className="flex max-w-3xl flex-col gap-4">
      <h2 className="m-0 text-lg font-semibold">{t('theme.title')}</h2>
      <p className="m-0 text-sm text-muted-foreground">{t('theme.intro')}</p>
      {problem ? (
        <p role="alert" data-slot="theme-problem" className="m-0 text-sm text-destructive">
          {problem}
        </p>
      ) : null}

      <section className="flex flex-col gap-4 rounded-md border p-3">
        {textField(
          'appName',
          t('theme.appName'),
          t('theme.appNameHint', { max: APP_NAME_MAX }),
          t('theme.appNameShows', { value: nameShown }),
          APP_NAME_MAX,
        )}
        {textField(
          'shortName',
          t('theme.shortName'),
          t('theme.shortNameHint', { max: SHORT_NAME_MAX }),
          t('theme.shortNameShows', { value: shortShown }),
          SHORT_NAME_MAX,
        )}
      </section>

      <section className="flex flex-col gap-4 rounded-md border p-3">
        {colorField('primary', t('theme.primary'))}
        {colorField('accent', t('theme.accent'))}
      </section>

      <section data-slot="theme-logo" className="flex flex-col gap-2 rounded-md border p-3">
        <Label htmlFor={`${base}-logo`}>{t('theme.logo')}</Label>
        <span className="text-sm text-muted-foreground">{t('theme.logoHint')}</span>
        {logoId ? (
          <img
            src={`/api/files/${logoId}`}
            alt={t('theme.logoAlt')}
            className="h-12 w-auto max-w-48 self-start object-contain"
          />
        ) : (
          <span className="text-sm">{t('theme.logoNone')}</span>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id={`${base}-logo`}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={busy !== null}
            onChange={(e) => void chooseLogo(e)}
            className="max-w-sm"
          />
          {logoId ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy !== null}
              onClick={() => change(setLogo(bodyRef.current, undefined))}
            >
              {t('theme.removeLogo')}
            </Button>
          ) : null}
        </div>
        {busy === 'logo' ? (
          <span role="status" className="text-sm">
            {t('theme.uploading')}
          </span>
        ) : null}
      </section>

      <section data-slot="theme-icon" className="flex flex-col gap-2 rounded-md border p-3">
        <Label htmlFor={`${base}-icon`}>{t('theme.icon')}</Label>
        <span className="text-sm text-muted-foreground">{t('theme.iconHint')}</span>
        {icon192 ? (
          <img
            src={`/api/files/${icon192}`}
            alt={t('theme.iconAlt')}
            className="size-12 self-start"
          />
        ) : (
          <span className="text-sm">{t('theme.iconNone')}</span>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id={`${base}-icon`}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            disabled={busy !== null}
            onChange={(e) => void chooseIcon(e)}
            className="max-w-sm"
          />
          {icon192 ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy !== null}
              onClick={() => change(setIcons(bodyRef.current, undefined))}
            >
              {t('theme.removeIcon')}
            </Button>
          ) : null}
        </div>
        {busy === 'icon' ? (
          <span role="status" className="text-sm">
            {t('theme.uploading')}
          </span>
        ) : null}
      </section>
    </div>
  );
}
