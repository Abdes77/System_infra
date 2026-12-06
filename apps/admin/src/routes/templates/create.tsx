// The "Create template" dialog: key and name. The template starts without a version; its draft is
// edited next.
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Input,
  Label,
} from '@erp/ui';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { type FormEvent, useState } from 'react';
import { api, issuesOf } from '../../api';

export function CreateTemplate() {
  const { t } = useTranslation('admin');
  const router = useRouter();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState('');
  const [name, setName] = useState('');
  const [issues, setIssues] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);

  const create = useMutation({
    mutationFn: () => api.templates.create({ key, name }),
    onSuccess: async (made) => {
      await queryClient.invalidateQueries({ queryKey: ['templates'] });
      setOpen(false);
      await router.navigate({ to: '/templates/$templateId', params: { templateId: made.id } });
    },
    onError: (error) => {
      const found = issuesOf(error);
      setIssues(Object.fromEntries(found.map((i) => [i.path, i.code])));
      setFailed(found.length === 0);
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setIssues({});
    setFailed(false);
    create.mutate();
  }
  const problem = (field: string) =>
    issues[field] ? (
      <p role="alert" className="text-sm text-destructive">
        {t(`templatesPage.create.issue.${issues[field]}`, {
          defaultValue: t('templatesPage.create.issue.invalid'),
        })}
      </p>
    ) : null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>{t('templatesPage.create.open')}</Button>
      </DialogTrigger>
      <DialogContent closeLabel={t('common:close')}>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t('templatesPage.create.title')}</DialogTitle>
            <DialogDescription>{t('templatesPage.create.description')}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="template-key">{t('templatesPage.create.key')}</Label>
            <Input
              id="template-key"
              required
              autoCapitalize="none"
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
            {problem('key')}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="template-name">{t('templatesPage.create.name')}</Label>
            <Input
              id="template-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            {problem('name')}
          </div>
          {failed ? (
            <p role="alert" className="text-sm text-destructive">
              {t('templatesPage.create.failed')}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="submit" disabled={create.isPending}>
              {t('templatesPage.create.submit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
