// `/passkeys`: the passkeys of the signed-in staff member, listed, added with a name and removed
// after a question. No rename: the server has none. The last one may be removed, because the emailed
// code with the authenticator always remains. Adding and removing need a sign-in of the last
// 15 minutes; an older one is asked to sign in again, which leads back here.
import { useTranslation } from '@erp/i18n';
import { Button, Input } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { listPasskeys, type Passkey, removePasskey, signOut } from '../api';
import {
  ConfirmDialog,
  Field,
  FormDrawer,
  issueText,
  PageState,
  ProblemText,
  TOUCH,
} from './page-parts';
import { useSameStaff } from './same-staff';

/** The longest name the field takes. */
const NAME_MAX_LENGTH = 64;

export function PasskeysPage() {
  const { t, i18n } = useTranslation('admin');
  const router = useRouter();
  const query = useQuery({
    queryKey: ['passkeys'],
    queryFn: listPasskeys,
    gcTime: 0,
    staleTime: 0,
  });
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string>();
  const [removing, setRemoving] = useState<Passkey | null>(null);
  /** Why the last answer of the open drawer or question did not do it. */
  const [problem, setProblem] = useState<string | string[] | null>(null);
  /** The sign-in is too old to add or remove. */
  const [old, setOld] = useState(false);
  const [againFailed, setAgainFailed] = useState(false);
  const [said, setSaid] = useState('');
  const sameForAdd = useSameStaff(adding);
  const sameForRemove = useSameStaff(removing !== null);
  const supported = typeof window.PublicKeyCredential === 'function';
  const day = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' });
  const nameOf = (passkey: Passkey) => passkey.name || t('passkeysPage.unnamed');
  const words = problem === null ? undefined : [problem].flat();

  function begin() {
    setProblem(null);
    setSaid('');
    setOld(false);
  }
  function openAdd() {
    begin();
    setName('');
    setNameError(undefined);
    setAdding(true);
  }

  function add(): Promise<void> | undefined {
    const typed = name.trim();
    if (!typed) {
      setNameError(t('pageParts.issue.required'));
      return undefined;
    }
    setProblem(null);
    return (async () => {
      try {
        await sameForAdd();
        const { addPasskey } = await import('../passkey');
        const out = await addPasskey(typed);
        if (out === 'closed' || out === 'exists') {
          setProblem(`passkeysPage.${out}`);
          return;
        }
        if (out === 'failed') setProblem('passkeysPage.addFailed');
        else {
          setAdding(false);
          if (out === 'old') setOld(true);
          else setSaid(t('passkeysPage.added'));
        }
        // Also after a failure: an answer that was lost may have added it.
        void query.refetch();
      } catch (error) {
        setProblem(issueText('passkeysPage', error).problem);
      }
    })();
  }

  async function remove(passkey: Passkey): Promise<void> {
    setProblem(null);
    try {
      await sameForRemove();
      const out = await removePasskey(passkey.id);
      if (out === 'failed') setProblem('passkeysPage.removeFailed');
      else {
        setRemoving(null);
        if (out === 'old') setOld(true);
        else setSaid(t('passkeysPage.removed'));
      }
      void query.refetch();
    } catch (error) {
      setProblem(issueText('passkeysPage', error).problem);
    }
  }

  async function signInAgain() {
    setAgainFailed(false);
    // A sign-out the server refused leaves the sign-in as old as it was: the sign-in page would
    // send it straight on to the start, without a word.
    if (await signOut().catch(() => false)) router.history.push('/login?next=passkeys');
    else setAgainFailed(true);
  }

  return (
    <div data-slot="passkeys-page" className={`flex min-w-0 flex-col gap-5 ${TOUCH}`}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h1 data-slot="page-title" tabIndex={-1} className="m-0 text-2xl font-bold outline-none">
            {t('passkeysPage.title')}
          </h1>
          <p className="m-0 text-sm text-muted-foreground">{t('passkeysPage.intro')}</p>
        </div>
        {supported ? (
          <Button type="button" onClick={openAdd}>
            {t('passkeysPage.add')}
          </Button>
        ) : null}
      </div>
      {supported ? null : <p className="m-0 text-sm">{t('passkeysPage.unsupported')}</p>}
      <p role="status" className={said ? 'm-0 text-sm' : 'sr-only'}>
        {said}
      </p>
      {old ? (
        <div
          role="alert"
          data-slot="sign-in-again"
          className="flex flex-col items-start gap-2 rounded-lg border p-3"
        >
          <p className="m-0 text-sm">{t('passkeysPage.again')}</p>
          <Button type="button" variant="outline" onClick={() => void signInAgain()}>
            {t('passkeysPage.againButton')}
          </Button>
          {againFailed ? (
            <p className="m-0 text-sm text-destructive">{t('passkeysPage.againFailed')}</p>
          ) : null}
        </div>
      ) : null}
      <PageState
        query={query}
        loading={t('passkeysPage.loading')}
        failed={t('passkeysPage.failed')}
        empty={(list) =>
          list.length === 0
            ? { title: t('passkeysPage.emptyTitle'), text: t('passkeysPage.emptyText') }
            : null
        }
      >
        {(list) => (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {list.map((passkey) => (
              <li
                key={passkey.id}
                data-passkey={passkey.name ?? ''}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-3"
              >
                <div className="min-w-0">
                  <p className="m-0 font-semibold break-words">
                    <bdi>{nameOf(passkey)}</bdi>
                  </p>
                  <p className="m-0 text-sm text-muted-foreground">
                    {t('passkeysPage.addedOn', { date: day.format(new Date(passkey.createdAt)) })}
                    {' · '}
                    {t(passkey.backedUp ? 'passkeysPage.synced' : 'passkeysPage.local')}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  aria-label={t('passkeysPage.removeNamed', { name: nameOf(passkey) })}
                  onClick={() => {
                    begin();
                    setRemoving(passkey);
                  }}
                >
                  {t('passkeysPage.remove')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </PageState>
      <FormDrawer
        open={adding}
        title={t('passkeysPage.addTitle')}
        onSubmit={add}
        onClose={() => setAdding(false)}
        dirty={name !== ''}
        busy={false}
        problem={words ? <ProblemText issue={{ fields: {}, problem: words }} /> : undefined}
      >
        <Field
          id="passkey-name"
          label={t('passkeysPage.name')}
          help={t('passkeysPage.nameHelp')}
          required
          error={nameError}
        >
          {(control) => (
            <Input
              {...control}
              value={name}
              maxLength={NAME_MAX_LENGTH}
              autoComplete="off"
              onChange={(event) => {
                setName(event.target.value);
                setNameError(undefined);
                setProblem(null);
              }}
            />
          )}
        </Field>
      </FormDrawer>
      <ConfirmDialog
        open={removing !== null}
        title={t('passkeysPage.removeTitle')}
        text={t('passkeysPage.removeText', { name: removing ? nameOf(removing) : '' })}
        confirm={t('passkeysPage.remove')}
        destructive
        problem={words ? t(words) : undefined}
        onConfirm={() => (removing ? remove(removing) : undefined)}
        onClose={() => setRemoving(null)}
      />
    </div>
  );
}
