// The person's own page (QU23.12): the name, which they may change, their address and the record
// they stand for to read, and the way out.
import { useTranslation } from '@erp/i18n';
import { Button, PageHeader } from '@erp/ui';
import { type FormEvent, useRef, useState } from 'react';
import { TextField } from '../field';
import { saveName, signOut, useMe } from '../session';

/** The most the server keeps (`PORTAL_NAME_MAX` of the contract). */
const NAME_MAX = 100;

type Saving = 'idle' | 'saving' | 'saved' | 'nameMissing' | 'refused';

export function Profile() {
  const { t } = useTranslation(['portal', 'common']);
  const { portalUser, record } = useMe();
  /** What is typed; null while it is the name that is saved. */
  const [typed, setTyped] = useState<string | null>(null);
  const [state, setState] = useState<Saving>('idle');
  const input = useRef<HTMLInputElement>(null);
  const underWay = useRef(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (underWay.current) return;
    const name = (typed ?? portalUser.name).trim();
    underWay.current = true;
    setState('saving');
    let outcome: Saving = 'nameMissing';
    if (name) {
      outcome = await saveName(name).then(
        () => 'saved',
        () => 'refused',
      );
    }
    underWay.current = false;
    setState(outcome);
    // Unless it was typed on in the meantime.
    if (outcome === 'saved') setTyped((now) => (now === typed ? null : now));
    else input.current?.focus();
  }

  const saving = state === 'saving';
  const problem = state === 'nameMissing' || state === 'refused' ? t(`profile.${state}`) : null;
  return (
    <section className="flex w-full max-w-md flex-col gap-6">
      <PageHeader title={t('profile.title')} />
      <form noValidate aria-busy={saving} onSubmit={save} className="flex flex-col gap-4">
        <TextField
          ref={input}
          label={t('profile.name')}
          autoComplete="name"
          maxLength={NAME_MAX}
          value={typed ?? portalUser.name}
          problem={problem}
          onChange={(event) => {
            setTyped(event.target.value);
            if (!saving) setState('idle');
          }}
        />
        <Button type="submit" aria-disabled={saving} className="self-start max-md:h-11">
          {t(saving ? 'common:saving' : 'common:save')}
        </Button>
        <p role="status" className="text-sm text-muted-foreground empty:hidden">
          {state === 'saved' ? t('profile.saved') : null}
        </p>
      </form>
      <dl className="flex flex-col gap-4">
        <Fact name={t('profile.email')} value={portalUser.email} />
        {record?.label ? <Fact name={t('profile.record')} value={record.label} /> : null}
      </dl>
      <Button
        variant="outline"
        className="self-start max-md:h-11"
        // The layout leads to the sign-in page, which says how it went.
        onClick={() => void signOut()}
      >
        {t('profile.signOut')}
      </Button>
    </section>
  );
}

const Fact = ({ name, value }: { name: string; value: string }) => (
  <div className="flex flex-col gap-1">
    <dt className="text-sm font-medium">{name}</dt>
    <dd className="text-muted-foreground wrap-anywhere">{value}</dd>
  </div>
);
