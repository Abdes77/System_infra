// The card of a workspace whose meetings are not set up: "Set up meetings", or in words what is
// missing when that would be refused (QU17.23).
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { CARD } from './fields';
import { type BindingIssue, bindingTextKey } from './model';

export function SetUp({
  issues,
  busy,
  onSetUp,
}: {
  issues: BindingIssue[];
  busy: boolean;
  onSetUp(): void;
}) {
  const { t } = useTranslation('meetings');
  // A stored setup that no longer fits (`schedule_binding_stale`) can be set up again; the other
  // codes say why setting up would be refused.
  const missing = issues.filter((issue) => bindingTextKey(issue.code) !== null);
  const stale = issues.length > 0 && missing.length === 0;
  return (
    <div
      id="scheduling-set-up"
      tabIndex={-1}
      data-slot="set-up"
      className={`${CARD} flex flex-col items-start gap-2 text-sm`}
    >
      <p>{t(stale ? 'settings.notSetUp.stale' : 'settings.notSetUp.text')}</p>
      {missing.length > 0 ? (
        <>
          <p className="text-muted-foreground">{t('settings.notSetUp.missing')}</p>
          <ul className="list-disc ps-5 text-muted-foreground">
            {missing.map((issue) => (
              <li key={`${issue.code} ${issue.key}`}>
                {t(bindingTextKey(issue.code) as string, { key: issue.key })}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <Button
          type="button"
          variant="outline"
          className="max-md:h-11"
          disabled={busy}
          onClick={onSetUp}
        >
          {t('settings.notSetUp.setUp')}
        </Button>
      )}
    </div>
  );
}
