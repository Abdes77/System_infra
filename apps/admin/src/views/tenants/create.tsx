// The "Create tenant" dialog: name, subdomain, owner email and plan. The API makes the owner user
// when the address is new and provisions the workspace like a paid signup; the page then opens
// the new tenant.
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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { type FormEvent, useState } from 'react';
import { api, issuesOf, plansQuery } from '../../api';

type Issues = Record<string, string>;

export function CreateTenant() {
  const { t } = useTranslation('admin');
  const router = useRouter();
  const queryClient = useQueryClient();
  const plans = useQuery(plansQuery());
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [subdomain, setSubdomain] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [planKey, setPlanKey] = useState('');
  const [issues, setIssues] = useState<Issues>({});
  const [failed, setFailed] = useState(false);

  const sold = plans.data?.plans.filter((plan) => !plan.retired) ?? [];
  const chosenPlan = planKey || sold[0]?.key || '';
  const create = useMutation({
    mutationFn: () =>
      api.tenants.create({
        name,
        subdomain,
        ownerEmail,
        planKey: chosenPlan,
      }),
    onSuccess: async (made) => {
      await queryClient.invalidateQueries({ queryKey: ['tenants'] });
      setOpen(false);
      await router.navigate({ to: '/tenants/$tenantId', params: { tenantId: made.id } });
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
        {t(`create.issue.${issues[field]}`, { defaultValue: t('create.issue.invalid') })}
      </p>
    ) : null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>{t('create.open')}</Button>
      </DialogTrigger>
      <DialogContent closeLabel={t('common:close')}>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{t('create.title')}</DialogTitle>
            <DialogDescription>{t('create.description')}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="tenant-name">{t('create.name')}</Label>
            <Input
              id="tenant-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            {problem('name')}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="tenant-subdomain">{t('create.subdomain')}</Label>
            <Input
              id="tenant-subdomain"
              required
              autoCapitalize="none"
              value={subdomain}
              onChange={(e) => setSubdomain(e.target.value)}
            />
            {problem('subdomain')}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="tenant-owner">{t('create.ownerEmail')}</Label>
            <Input
              id="tenant-owner"
              type="email"
              required
              value={ownerEmail}
              onChange={(e) => setOwnerEmail(e.target.value)}
            />
            {problem('ownerEmail')}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="tenant-plan">{t('create.plan')}</Label>
            <select
              id="tenant-plan"
              className="h-9 rounded-md border bg-transparent px-3 text-sm"
              value={chosenPlan}
              onChange={(e) => setPlanKey(e.target.value)}
            >
              {sold.map((plan) => (
                <option key={plan.key} value={plan.key}>
                  {plan.name || plan.key}
                </option>
              ))}
            </select>
            {problem('planKey')}
          </div>
          {failed ? (
            <p role="alert" className="text-sm text-destructive">
              {t('create.failed')}
            </p>
          ) : null}
          <DialogFooter>
            <Button type="submit" disabled={create.isPending || chosenPlan === ''}>
              {t('create.submit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
