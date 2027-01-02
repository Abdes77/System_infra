// The drawer *Forget a visitor* (autobuild/SPEC.md Q45.312, Q45.316): says what will happen, lets a
// record be chosen, asks once more and names it, then calls `siteVisitors.forget`.
import { RecordPicker, useLabels } from '@erp/blocks';
import { text, useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
} from '@erp/ui';
import { SELECT_CLASS, useReturnFocus } from '@erp/ui/page-parts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { configQuery, errorCode, queryClient } from '../../api';
import { ownWork } from '../../own-api';
import { FormDrawer } from '../settings/parts/FormDrawer';
import { PageStateView } from '../settings/parts/PageFrame';
import { siteReason } from './reason';

/** What a refusal means here; for every other one `siteReason`. */
const REFUSALS: Readonly<Record<string, string>> = {
  TENANT_READ_ONLY: 'billing:readOnly.refused',
  FORBIDDEN: 'sites:visitors.forget.forbidden',
  NOT_FOUND: 'sites:visitors.forget.gone',
};
const refusalOf = (error: unknown): string => REFUSALS[errorCode(error) ?? ''] ?? siteReason(error);

type Chosen = { typeId: string; recordId: string };

export function ForgetDrawer({
  onClose,
  onForgotten,
}: {
  onClose: () => void;
  /** Called before the closing with the number of visitors that were forgotten; 0 is an answer. */
  onForgotten: (visitors: number) => void;
}) {
  const { t, i18n } = useTranslation(['sites', 'billing', 'common']);
  const lang = i18n.language;
  const id = useId();
  const [work] = useState(ownWork);
  const config = useQuery(configQuery(), queryClient);
  const [typeId, setTypeId] = useState('');
  const [recordId, setRecordId] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const questionFocus = useReturnFocus();

  const forgetting = useMutation(
    {
      mutationFn: (chosen: Chosen) => work.api.siteVisitors.forget(chosen),
      onSuccess: ({ visitors }) => {
        if (!work.cache.mine()) return;
        onForgotten(visitors);
        onClose();
      },
    },
    queryClient,
  );

  const types = (config.data?.config.recordTypes ?? []).filter((type) => type.access.read.allow);
  // A type whose records have no name is not offered: nobody could tell whom they choose.
  const named = types
    .filter((type) => type.labelFieldId)
    .sort((a, b) => text(a.name, lang).localeCompare(text(b.name, lang), lang));
  const choose = (type: string, record: string | null) => {
    if (!forgetting.isPending) forgetting.reset();
    setTypeId(type);
    setRecordId(record);
  };

  return (
    <FormDrawer
      open
      title={t('visitors.forget.title')}
      description={t('visitors.forget.help')}
      dirty={false}
      saving={forgetting.isPending}
      saveLabel={t('visitors.forget.save')}
      canSave={recordId !== null}
      cannotSaveReason={t('visitors.forget.choose')}
      noSave={config.data !== undefined && named.length === 0}
      problem={forgetting.error ? t(refusalOf(forgetting.error)) : undefined}
      onSubmit={() => setAsking(true)}
      onClose={onClose}
    >
      <p className="text-sm">{t('visitors.forget.what')}</p>
      <p className="text-sm">{t('visitors.forget.stays')}</p>
      <PageStateView
        state={
          config.data
            ? { kind: 'ready' }
            : config.isError
              ? { kind: 'error', onRetry: () => void config.refetch() }
              : { kind: 'loading' }
        }
      >
        {named.length === 0 ? (
          <p className="text-sm">{t('visitors.forget.noType')}</p>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor={`${id}-type`}>{t('visitors.forget.type')}</Label>
              <select
                id={`${id}-type`}
                className={SELECT_CLASS}
                disabled={forgetting.isPending}
                value={typeId}
                onChange={(event) => choose(event.target.value, null)}
              >
                <option value="">{t('visitors.forget.noChoice')}</option>
                {named.map((type) => (
                  <option key={type.id} value={type.id}>
                    {text(type.name, lang)}
                  </option>
                ))}
              </select>
            </div>
            {typeId ? (
              <div className="flex min-w-0 flex-col gap-1.5">
                <Label htmlFor={`${id}-record`}>{t('visitors.forget.record')}</Label>
                <RecordPicker
                  key={typeId}
                  id={`${id}-record`}
                  typeId={typeId}
                  recordTypes={types}
                  value={recordId}
                  disabled={forgetting.isPending}
                  onChange={(record) => choose(typeId, record)}
                />
              </div>
            ) : null}
          </div>
        )}
      </PageStateView>
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent closeLabel={t('common:close')} className="bg-card" {...questionFocus}>
          {recordId === null ? null : (
            <Question
              chosen={{ typeId, recordId }}
              onKeep={() => setAsking(false)}
              onForget={(chosen) => {
                setAsking(false);
                forgetting.mutate(chosen);
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </FormDrawer>
  );
}

/** The question before it is done, with the name of the record that was chosen. */
function Question({
  chosen,
  onKeep,
  onForget,
}: {
  chosen: Chosen;
  onKeep: () => void;
  onForget: (chosen: Chosen) => void;
}) {
  const { t } = useTranslation(['sites', 'common']);
  const name = useLabels(chosen.typeId, [chosen.recordId]).labels[chosen.recordId];
  return (
    <>
      <DialogHeader className="px-6 sm:ps-0">
        <DialogTitle className="leading-snug wrap-anywhere">
          {name ? t('visitors.forget.ask', { name }) : t('visitors.forget.askNameless')}
        </DialogTitle>
        <DialogDescription>{t('visitors.forget.askText')}</DialogDescription>
      </DialogHeader>
      <DialogFooter className="flex-col">
        <Button type="button" variant="outline" onClick={onKeep}>
          {t('common:cancel')}
        </Button>
        <Button type="button" variant="destructive" onClick={() => onForget(chosen)}>
          {t('visitors.forget.confirm')}
        </Button>
      </DialogFooter>
    </>
  );
}
