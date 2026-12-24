// The drawer of a website chat: added new, or edited. The server makes its key and its secret; the
// page never sees the secret. Once the chat is added the drawer shows the line for the website.
// "End all running chats" renews the secret and leaves the key, so the line stays as it is.
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Textarea,
} from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { api, queryClient } from '../../../../api';
import { channelsQuery } from '../channel-actions';
import type { Channel, ChannelFormProps } from '../kinds';
import { ActionButton } from '../parts/action-button';
import { useConflict } from '../parts/conflict';
import { answerLost, type Refusal, refusalAt } from '../parts/error-text';
import { Field } from '../parts/field';
import { FormDrawer } from '../parts/form-drawer';
import { AS_LOADED, refreshInbox } from '../parts/queries';
import { isReadOnly } from '../parts/read-only';
import { useSend } from '../parts/use-send';
import { MAX_SITES, type Site, siteFor, wwwTwin } from './origins';
import { Snippet, sitesOf } from './Snippet';

/** The longest greeting, counted after trimming, as the server counts it. */
export const MAX_GREETING = 500;

const SITES = 'settings.allowedOrigins';
const GREETING = 'settings.greeting';

type Settings = Channel['settings'];
type Change =
  | { what: 'create'; input: Parameters<typeof api.inbox.channels.create>[0] }
  | { what: 'save'; input: Parameters<typeof api.inbox.channels.update>[0] }
  | { what: 'renew'; input: Parameters<typeof api.inbox.widget.rotateKey>[0] };

/** The settings as sent: they replace all, so every stored member goes back with them. */
export function settingsOf(stored: Settings, sites: string[], greeting: string): Settings {
  const { greeting: _, ...kept } = stored;
  const text = greeting.trim();
  return { ...kept, allowedOrigins: sites, ...(text === '' ? {} : { greeting: text }) };
}

const greetingOf = (channel: Channel | undefined): string =>
  typeof channel?.settings.greeting === 'string' ? channel.settings.greeting : '';

/** Said once the chat is added: what to do next. It takes the focus from the button that sent it. */
function Added() {
  const { t } = useTranslation('channels');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
  }, []);
  return (
    <Alert ref={box} tabIndex={-1} data-slot="website-added">
      <AlertDescription className="text-foreground">{t('website.added')}</AlertDescription>
    </Alert>
  );
}

export function WebsiteForm({ channel, me, returnFocus, onClose }: ChannelFormProps) {
  const { t } = useTranslation('channels');
  const runtime = useQueryClient();
  const offId = useId();
  const waitId = useId();
  const channels = useQuery({ ...channelsQuery(), ...AS_LOADED }, queryClient);
  // The channel as it was read for this form: what a change names and starts from. It moves only
  // when this form changed it or a conflict had it read again.
  const [base, setBase] = useState<Channel | undefined>(channel);
  // What the help beside the line judges by: the list's row, which knows of a later change.
  const current = channels.data?.items.find((c) => c.id === base?.id) ?? base;
  const [name, setName] = useState(channel?.name ?? '');
  const [sites, setSites] = useState(() => sitesOf(channel));
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState<Refusal | undefined>();
  // What was last done to the list, in words, and the site whose `www.` twin is offered.
  const [said, setSaid] = useState('');
  const [last, setLast] = useState<string | null>(null);
  const [greeting, setGreeting] = useState(() => greetingOf(channel));
  // The list as last sent: the server names a refused site by its place in it.
  const [sent, setSent] = useState<string[]>([]);
  const [sending, setSending] = useState<Change['what'] | null>(null);
  const [asking, setAsking] = useState(false);
  const [renewed, setRenewed] = useState(false);
  const siteInput = useRef<HTMLInputElement>(null);
  const greetingInput = useRef<HTMLTextAreaElement>(null);
  const renewButton = useRef<HTMLButtonElement>(null);
  const adding = channel === undefined;
  const made = adding && base !== undefined;
  const readOnly = isReadOnly(me);
  const off = readOnly ? offId : undefined;

  const saving = useSend({
    mutationFn: (change: Change) => {
      if (change.what === 'create') return api.inbox.channels.create(change.input);
      if (change.what === 'save') return api.inbox.channels.update(change.input);
      return api.inbox.widget.rotateKey(change.input);
    },
    onSettled: () => refreshInbox(runtime),
  });
  const conflict = useConflict(saving.error, async () => {
    const read = await channels.refetch({ throwOnError: true });
    const fresh = read.data?.items.find((c) => c.id === base?.id);
    if (fresh) setBase(fresh);
  });
  // Until the current version is read, a renewal would only conflict again.
  const waits = conflict.state === 'reading' || conflict.state === 'failed';
  const at = (path: string) => refusalAt(saving.error, path);
  const refused = sent.filter((_, n) => at(`${SITES}.${n}`) !== undefined);
  const stillRefused = refused.some((site) => sites.includes(site));
  const siteRefusal =
    problem ?? at(SITES) ?? (stillRefused ? { code: 'invalid_setting', path: SITES } : undefined);
  const tooLong = greeting.trim().length > MAX_GREETING;

  const send = (change: Change) => {
    // One change at a time (`useSend` would ignore it, but the label of the one on its way stays).
    if (saving.working) return;
    setSending(change.what);
    setRenewed(false);
    saving.send(change, (stored) => {
      if (change.what === 'save') {
        onClose();
        return;
      }
      setBase(stored);
      setRenewed(change.what === 'renew');
    });
  };

  /** Adds the site in `text`; the list with it, or null when it was refused with its words. */
  const add = (text: string): string[] | null => {
    const site: Site = siteFor(text, sites);
    if ('problem' in site) {
      setProblem({ code: site.problem, path: 'website.site' });
      setSaid('');
      return null;
    }
    const all = [...sites, site.origin];
    setSites(all);
    setTyped('');
    setProblem(undefined);
    setLast(site.origin);
    setSaid(t(`website.site.${site.from}`, { site: site.origin }));
    return all;
  };
  const addTyped = () => {
    if (!readOnly) add(typed);
    siteInput.current?.focus();
  };
  const remove = (site: string) => {
    setSites((all) => all.filter((s) => s !== site));
    setProblem(undefined);
    setLast(null);
    setSaid(t('website.site.removed', { site }));
    siteInput.current?.focus();
  };

  const twin = last !== null && sites.includes(last) ? wwwTwin(last) : null;
  const offer = twin !== null && !sites.includes(twin) && sites.length < MAX_SITES ? twin : null;

  const submit = () => {
    if (made) {
      onClose();
      return;
    }
    // A site typed and not added yet is meant to be one: it is taken, or its refusal is read.
    const all = typed.trim() === '' ? sites : add(typed);
    if (all === null) {
      siteInput.current?.focus();
      return;
    }
    if (tooLong) {
      greetingInput.current?.focus();
      return;
    }
    if (!saving.working) setSent(all);
    const settings = settingsOf(base?.settings ?? {}, all, greeting);
    if (base === undefined) {
      send({ what: 'create', input: { kind: 'widget', name: name.trim(), settings } });
      return;
    }
    // The settings go only when the sites or the greeting changed: one stored member the server
    // does not take must not stand in the way of a rename. Nothing changed: nothing is sent.
    // Not after a lost answer: that save may have been stored, and `base` does not know.
    const asStored =
      greeting.trim() === greetingOf(base).trim() &&
      JSON.stringify(all) === JSON.stringify(sitesOf(base));
    if (asStored && name.trim() === base.name && !answerLost(saving.error)) {
      onClose();
      return;
    }
    send({
      what: 'save',
      input: {
        id: base.id,
        expectedVersion: base.version,
        name: name.trim(),
        ...(asStored ? {} : { settings }),
      },
    });
  };

  const renew = () => {
    setAsking(false);
    if (base === undefined) return;
    send({ what: 'renew', input: { id: base.id, expectedVersion: base.version } });
  };

  const title = made ? 'madeTitle' : adding ? 'addTitle' : 'editTitle';
  return (
    <FormDrawer
      title={t(`website.${title}`)}
      description={t('website.description')}
      submitLabel={t(`website.${made ? 'done' : adding ? 'add' : 'save'}`)}
      working={saving.working && sending !== 'renew'}
      busy={saving.working && sending === 'renew'}
      // Nothing is left to change once the chat is added: "Done" stays on.
      readOnly={readOnly && !made}
      error={saving.error}
      shown={new Set(['name', GREETING, SITES, ...sent.map((_, n) => `${SITES}.${n}`)])}
      conflict={conflict}
      returnFocus={returnFocus}
      onClose={onClose}
      onSubmit={submit}
      withoutCancel={made}
    >
      {readOnly ? (
        <span id={offId} className="sr-only">
          {t('readOnly')}
        </span>
      ) : null}
      {waits ? (
        <span id={waitId} className="sr-only">
          {t(`conflict.${conflict.state}`)}
        </span>
      ) : null}
      {made ? (
        <Added />
      ) : (
        <>
          <Field
            label={t('website.name')}
            help={t('website.nameHelp')}
            required
            refusal={at('name')}
          >
            {(control) => (
              <Input
                {...control}
                data-field="name"
                dir="auto"
                autoComplete="off"
                readOnly={readOnly}
                className="max-md:h-11"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            )}
          </Field>
          <div data-slot="sites" className="flex flex-col gap-2">
            <Field
              label={t('website.sites')}
              help={t('website.sitesHelp', { max: MAX_SITES })}
              refusal={siteRefusal}
            >
              {(control) => (
                <div className="flex gap-2">
                  <Input
                    {...control}
                    ref={siteInput}
                    data-field="site"
                    dir="ltr"
                    inputMode="url"
                    autoCapitalize="none"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={t('website.sitePlaceholder')}
                    readOnly={readOnly}
                    className="max-md:h-11"
                    value={typed}
                    onKeyDown={(event) => {
                      // Enter adds the site; with nothing typed it saves, as in every other input.
                      if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                      if (typed.trim() === '') return;
                      event.preventDefault();
                      addTyped();
                    }}
                    onChange={(event) => {
                      setTyped(event.target.value);
                      setProblem(undefined);
                    }}
                  />
                  <ActionButton
                    variant="outline"
                    data-action="add-site"
                    offBecause={off}
                    onClick={addTyped}
                  >
                    {t('website.site.add')}
                  </ActionButton>
                </div>
              )}
            </Field>
            <p
              role="status"
              data-slot="site-said"
              className="m-0 text-[13px] break-words empty:absolute"
            >
              {said}
            </p>
            {offer === null ? null : (
              <div data-slot="site-offer" className="flex flex-col items-start gap-2 text-[13px]">
                <p className="m-0">{t('website.site.twin')}</p>
                <ActionButton
                  variant="outline"
                  size="sm"
                  data-action="add-twin"
                  className="h-auto min-h-8 text-start break-all whitespace-normal"
                  offBecause={off}
                  onClick={() => {
                    add(offer);
                    siteInput.current?.focus();
                  }}
                >
                  {t('website.site.addTwin', { site: offer })}
                </ActionButton>
              </div>
            )}
            {sites.length === 0 ? (
              <p data-slot="no-sites" className="m-0 text-[13px] text-muted-foreground">
                {t('website.noSites')}
              </p>
            ) : (
              <ul
                aria-label={t('website.sites')}
                className="m-0 flex list-none flex-col gap-2 rounded-lg border p-3"
              >
                {sites.map((site) => (
                  <li key={site} data-site={site} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 text-sm">
                      <span dir="ltr" className="break-all">
                        {site}
                      </span>
                      {refused.includes(site) ? (
                        <span className="block text-[13px] text-destructive">
                          {t('website.site.refused')}
                        </span>
                      ) : null}
                    </span>
                    <ActionButton
                      variant="ghost"
                      size="sm"
                      data-action="remove-site"
                      aria-label={t('website.site.removeNamed', { site })}
                      offBecause={off}
                      onClick={() => remove(site)}
                    >
                      {t('website.site.remove')}
                    </ActionButton>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Field
            label={t('website.greeting')}
            help={t('website.greetingHelp', {
              used: greeting.trim().length,
              max: MAX_GREETING,
            })}
            refusal={tooLong ? { code: 'invalid_setting', path: GREETING } : at(GREETING)}
          >
            {(control) => (
              <Textarea
                {...control}
                ref={greetingInput}
                data-field="greeting"
                dir="auto"
                rows={3}
                readOnly={readOnly}
                value={greeting}
                onChange={(event) => setGreeting(event.target.value)}
              />
            )}
          </Field>
        </>
      )}
      {current === undefined ? null : <Snippet channel={current} me={me} />}
      {adding ? null : (
        <div className="flex flex-col items-start gap-1.5">
          <ActionButton
            ref={renewButton}
            variant="outline"
            data-action="renew"
            className="h-auto text-start whitespace-normal"
            working={saving.working}
            workingLabel={sending === 'renew' ? t('website.renew.working') : undefined}
            offBecause={off ?? (waits ? waitId : undefined)}
            onClick={() => setAsking(true)}
          >
            {t('website.renew.button')}
          </ActionButton>
          <p className="m-0 text-[13px] text-muted-foreground">{t('website.renew.help')}</p>
          <p role="status" data-slot="renewed" className="m-0 text-[13px] empty:absolute">
            {renewed ? t('website.renew.done') : ''}
          </p>
        </div>
      )}
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent
          closeLabel={t('common:close')}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            renewButton.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('website.renew.askTitle')}</DialogTitle>
            <DialogDescription>{t('website.renew.askText')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <ActionButton variant="outline" onClick={() => setAsking(false)}>
              {t('common:cancel')}
            </ActionButton>
            <ActionButton variant="destructive" data-action="confirm-renew" onClick={renew}>
              {t('website.renew.confirm')}
            </ActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </FormDrawer>
  );
}
