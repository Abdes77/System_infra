// `/settings/device`: "Data on devices" (docs/design/part-13.md 2.8, 4.1; Q13.15). A member who
// holds `customize` in a workspace that has the feature `device.copy` chooses between keeping a
// sealed copy of what users have seen, for a fast start, and keeping nothing on devices (shared
// or high-security machines). Saving "keep nothing" also empties this browser at once. Everyone
// else gets the not-found page. Data comes only from `api.device.*`.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button } from '@erp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { api, meQuery } from '../../api';
import { resumeDeviceCopy, stopDeviceCopy } from '../../device';
import { NotFound } from '../not-found';

type Mode = 'device' | 'memory';

const KEY = ['device', 'settings'] as const;
/** The choices in the order they are shown, with the catalog keys of their label and meaning. */
const CHOICES: readonly { mode: Mode; label: string; help: string }[] = [
  { mode: 'device', label: 'copy', help: 'copyHelp' },
  { mode: 'memory', label: 'nothing', help: 'nothingHelp' },
];

export function DevicePage() {
  const { t } = useTranslation('device');
  const me = useQuery(meQuery());
  const allowed =
    me.data?.features.includes('device.copy') === true && me.data.grants.customize === true;
  const setting = useQuery({
    queryKey: KEY,
    queryFn: () => api.device.settingsGet(),
    enabled: allowed,
  });
  const stored = setting.data?.mode;
  const [choice, setChoice] = useState<Mode | null>(null);
  const [saved, setSaved] = useState<Mode | null>(null);
  const client = useQueryClient();
  // The radios show what is stored until the admin picks the other one.
  const shown = choice ?? stored ?? 'device';

  const save = useMutation({
    mutationFn: (mode: Mode) => api.device.settingsSet({ mode }),
    onSuccess: async (result) => {
      client.setQueryData(KEY, result);
      if (result.mode === 'memory') {
        // This browser stops writing and is emptied now; other devices follow at their next check.
        await stopDeviceCopy();
      } else {
        resumeDeviceCopy();
      }
      setSaved(result.mode);
    },
  });

  if (!me.data) return null;
  if (!allowed) return <NotFound />;

  function submit(event: FormEvent) {
    event.preventDefault();
    setSaved(null);
    save.mutate(shown);
  }

  return (
    <section className="flex max-w-3xl flex-col gap-6" aria-labelledby="device-title">
      <div className="flex flex-col gap-1">
        <h1 id="device-title" className="text-xl font-semibold">
          {t('title')}
        </h1>
        <p className="text-sm text-muted-foreground">{t('intro')}</p>
      </div>

      {setting.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{t('loadFailed')}</AlertDescription>
        </Alert>
      ) : null}
      {save.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{t('saveFailed')}</AlertDescription>
        </Alert>
      ) : null}
      {!setting.data && !setting.isError ? (
        <p className="text-sm text-muted-foreground">{t('loading')}</p>
      ) : null}

      {setting.data ? (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 text-lg font-medium">{t('choices')}</legend>
            {CHOICES.map(({ mode, label, help }) => (
              <div key={mode} className="flex items-start gap-3">
                <input
                  type="radio"
                  id={`device-mode-${mode}`}
                  name="device-mode"
                  value={mode}
                  checked={shown === mode}
                  onChange={() => {
                    setSaved(null);
                    setChoice(mode);
                  }}
                  aria-describedby={`device-mode-${mode}-help`}
                  className="mt-1 size-4 shrink-0 accent-primary"
                />
                <div className="flex flex-col gap-1">
                  <label htmlFor={`device-mode-${mode}`} className="text-sm font-medium">
                    {t(label)}
                  </label>
                  <p id={`device-mode-${mode}-help`} className="text-sm text-muted-foreground">
                    {t(help)}
                  </p>
                </div>
              </div>
            ))}
          </fieldset>
          <div>
            <Button type="submit" disabled={save.isPending || shown === stored}>
              {save.isPending ? t('saving') : t('save')}
            </Button>
          </div>
        </form>
      ) : null}

      <p role="status" className="text-sm" data-slot="device-saved" data-mode={saved ?? undefined}>
        {saved ? t(saved === 'memory' ? 'savedNothing' : 'savedCopy') : null}
      </p>
    </section>
  );
}
