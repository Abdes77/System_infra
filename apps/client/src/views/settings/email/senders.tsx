// The Senders tab: the addresses mail can come from, each with the status of its domain; create
// (on a verified domain), edit and remove.
import { newId } from '@erp/db/id';
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { api } from '../../../api';
import { ErrorNotice, LoadFailed } from './common';
import { DOMAINS_KEY } from './domains';

type Sender = Awaited<ReturnType<typeof api.emailSenders.list>>['items'][number];

const SENDERS_KEY = ['email', 'senders'] as const;

function EditDialog({
  sender,
  onClose,
  onSaved,
}: {
  sender: Sender | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation('email');
  const [displayName, setDisplayName] = useState(sender?.displayName ?? '');
  const [replyTo, setReplyTo] = useState(sender?.replyTo ?? '');
  const [isDefault, setIsDefault] = useState(sender?.isDefault ?? false);
  const save = useMutation({
    mutationFn: (id: string) =>
      api.emailSenders.update({
        id,
        displayName: displayName.trim(),
        replyTo: replyTo.trim() === '' ? null : replyTo.trim(),
        isDefault,
      }),
    onSuccess: onSaved,
  });
  return (
    <Dialog open={sender !== null} onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent closeLabel={t('common:close')}>
        <DialogHeader>
          <DialogTitle>{t('senders.editTitle', { address: sender?.address })}</DialogTitle>
          <DialogDescription>{t('senders.editText')}</DialogDescription>
        </DialogHeader>
        <ErrorNotice error={save.error} />
        <div className="flex flex-col gap-2">
          <Label htmlFor="email-edit-name">{t('senders.displayName')}</Label>
          <Input
            id="email-edit-name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
          />
          <Label htmlFor="email-edit-reply">{t('senders.replyTo')}</Label>
          <Input
            id="email-edit-reply"
            type="email"
            dir="ltr"
            value={replyTo}
            onChange={(e) => setReplyTo(e.target.value)}
          />
          <div className="flex items-center gap-2">
            <Checkbox
              id="email-edit-default"
              checked={isDefault}
              onCheckedChange={(v) => setIsDefault(v === true)}
            />
            <Label htmlFor="email-edit-default">{t('senders.isDefault')}</Label>
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button
            type="button"
            disabled={save.isPending || displayName.trim() === ''}
            onClick={() => sender && save.mutate(sender.id)}
          >
            {t('save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function SendersTab() {
  const { t } = useTranslation('email');
  const client = useQueryClient();
  const senders = useQuery({ queryKey: SENDERS_KEY, queryFn: () => api.emailSenders.list() });
  const domains = useQuery({ queryKey: DOMAINS_KEY, queryFn: () => api.emailDomains.list() });
  const verified = (domains.data?.items ?? []).filter((d) => d.status === 'verified');

  const [localPart, setLocalPart] = useState('');
  const [domain, setDomain] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [replyTo, setReplyTo] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<Sender | null>(null);
  const [removing, setRemoving] = useState<Sender | null>(null);

  const refresh = () => client.invalidateQueries({ queryKey: SENDERS_KEY });
  const create = useMutation({
    mutationFn: () =>
      api.emailSenders.create({
        id: newId(),
        localPart: localPart.trim(),
        domain,
        displayName: displayName.trim(),
        replyTo: replyTo.trim() === '' ? null : replyTo.trim(),
        isDefault,
      }),
    onSuccess: () => {
      setNotice(t('senders.created', { address: `${localPart.trim()}@${domain}` }));
      setLocalPart('');
      setDisplayName('');
      setReplyTo('');
      setIsDefault(false);
    },
    onError: setFailure,
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.emailSenders.remove({ id }),
    onSuccess: () => setNotice(t('senders.removed')),
    onError: setFailure,
    onSettled: refresh,
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setFailure(null);
    setNotice(null);
    create.mutate();
  }

  const items = senders.data?.items;
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-muted-foreground">{t('senders.intro')}</p>
      <ErrorNotice error={failure} />
      {notice ? (
        <p role="status" className="text-sm">
          {notice}
        </p>
      ) : null}
      {senders.isError ? <LoadFailed /> : null}
      {!items && !senders.isError ? (
        <p className="text-sm text-muted-foreground">{t('loading')}</p>
      ) : null}

      <form onSubmit={submit} className="flex flex-col gap-3" aria-label={t('senders.addHeading')}>
        <h2 className="text-lg font-medium">{t('senders.addHeading')}</h2>
        {verified.length === 0 && domains.data ? (
          <p className="text-sm text-muted-foreground">{t('senders.noVerifiedDomain')}</p>
        ) : null}
        <div className="flex flex-col gap-2">
          <Label htmlFor="email-sender-local">{t('senders.localPart')}</Label>
          <Input
            id="email-sender-local"
            dir="ltr"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={localPart}
            onChange={(e) => setLocalPart(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="email-sender-domain">{t('senders.domain')}</Label>
          <Select value={domain} onValueChange={setDomain}>
            <SelectTrigger id="email-sender-domain" aria-label={t('senders.domain')}>
              <SelectValue placeholder={t('senders.pickDomain')} />
            </SelectTrigger>
            <SelectContent>
              {verified.map((d) => (
                <SelectItem key={d.domain} value={d.domain}>
                  {d.domain}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="email-sender-name">{t('senders.displayName')}</Label>
          <Input
            id="email-sender-name"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="email-sender-reply">{t('senders.replyTo')}</Label>
          <Input
            id="email-sender-reply"
            type="email"
            dir="ltr"
            value={replyTo}
            onChange={(e) => setReplyTo(e.target.value)}
          />
        </div>
        <div className="flex items-center gap-2">
          <Checkbox
            id="email-sender-default"
            checked={isDefault}
            onCheckedChange={(v) => setIsDefault(v === true)}
          />
          <Label htmlFor="email-sender-default">{t('senders.isDefault')}</Label>
        </div>
        <div>
          <Button
            type="submit"
            disabled={
              create.isPending ||
              localPart.trim() === '' ||
              domain === '' ||
              displayName.trim() === ''
            }
          >
            {t('senders.add')}
          </Button>
        </div>
      </form>

      {items ? (
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-medium">{t('senders.listHeading')}</h2>
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('senders.none')}</p>
          ) : (
            <Table aria-label={t('senders.listHeading')}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('senders.address')}</TableHead>
                  <TableHead>{t('senders.displayName')}</TableHead>
                  <TableHead>{t('senders.replyTo')}</TableHead>
                  <TableHead>{t('senders.default')}</TableHead>
                  <TableHead>{t('senders.domainStatus')}</TableHead>
                  <TableHead>{t('senders.actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((s) => (
                  <TableRow key={s.id} data-sender={s.address}>
                    <TableCell dir="ltr" className="break-all">
                      {s.address}
                    </TableCell>
                    <TableCell>{s.displayName}</TableCell>
                    <TableCell dir="ltr" className="break-all">
                      {s.replyTo ?? ''}
                    </TableCell>
                    <TableCell>{s.isDefault ? t('senders.yes') : t('senders.no')}</TableCell>
                    <TableCell data-slot="sender-domain-status" data-status={s.domainStatus}>
                      {t(`domains.status.${s.domainStatus}`)}
                    </TableCell>
                    <TableCell className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setEditing(s)}
                      >
                        {t('senders.edit')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setRemoving(s)}
                      >
                        {t('senders.remove')}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      ) : null}

      <EditDialog
        key={editing?.id ?? 'none'}
        sender={editing}
        onClose={() => setEditing(null)}
        onSaved={() => {
          setEditing(null);
          setNotice(t('senders.saved'));
          // Never rejects: a read that fails is shown by the list itself.
          void refresh();
        }}
      />
      <Dialog open={removing !== null} onOpenChange={(open) => (open ? null : setRemoving(null))}>
        <DialogContent closeLabel={t('common:close')}>
          <DialogHeader>
            <DialogTitle>{t('senders.removeTitle', { address: removing?.address })}</DialogTitle>
            <DialogDescription>{t('senders.removeText')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRemoving(null)}>
              {t('cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                if (!removing) return;
                setFailure(null);
                setNotice(null);
                remove.mutate(removing.id);
                setRemoving(null);
              }}
            >
              {t('senders.remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
