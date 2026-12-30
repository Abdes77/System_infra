// `/upgrades/change-sets?new=1`: the change sets, and the form of a new one (QU19.6). Seen with
// `templates.read`, made with `templates.write`. This file holds the query, the change and the
// address; `change-sets-view.tsx` and `form.tsx` draw. Making a change set publishes nothing, and
// an address alone makes nothing.
import { useTranslation } from '@erp/i18n';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter, useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { api, errorCode, issuesOf } from '../../api';
import { validateChangeSetsSearch } from '../../views/care/routes';
import { UpgradeTabs } from '../../views/care/upgrade-tabs';
import { issueText, StaffPage, useMay } from '../../views/page-parts';
import { useSameStaff } from '../../views/same-staff';
import { useStaffName } from '../alerts/queries';
import { useAlive } from '../waves/form';
import { ChangeSetsView } from './change-sets-view';
import {
  checkForm,
  type FormErrors,
  type FormValues,
  formDefaults,
  formInput,
  serverErrors,
} from './form';
import { CHANGE_SETS_KEY, changeSetsQuery, MADE_KEY } from './queries';

export function ChangeSetsPage() {
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const mayWrite = useMay('templates.write');
  return (
    <div data-care-page="care-page:change-sets" className="flex min-w-0 flex-col gap-4">
      <UpgradeTabs current="changeSets" />
      <StaffPage
        title={t('changeSets.title')}
        intro={t('changeSets.intro')}
        permission="templates.read"
        action={
          mayWrite
            ? {
                label: t('changeSets.new'),
                onSelect: () => void navigate({ to: '/upgrades/change-sets', search: { new: 1 } }),
              }
            : undefined
        }
      >
        <ChangeSets />
      </StaffPage>
    </div>
  );
}

function ChangeSets() {
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const router = useRouter();
  const navigate = useNavigate();
  // The router hands on what the route's `validateSearch` dropped, so it is dropped here once more.
  const search = validateChangeSetsSearch(useSearch({ strict: false }));
  const mayWrite = useMay('templates.write');

  const list = useInfiniteQuery(changeSetsQuery());
  // A new change set moves the pages along: the same one can stand on two of them.
  const sets = [
    ...new Map(list.data?.pages.flatMap((page) => page.items).map((x) => [x.id, x])).values(),
  ];
  const staffName = useStaffName(sets.map((x) => x.createdBy));

  // ---------- the form ----------
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<FormValues>(formDefaults);
  const [opened, setOpened] = useState<FormValues>(values);
  const [errors, setErrors] = useState<FormErrors>({});
  // Whether the refusals are those of a Save: one of "Add" does not say "Nothing was saved".
  const [saveRefused, setSaveRefused] = useState(false);
  // Set from the first Save until it is refused: a second click sends nothing, also while the
  // drawer fades out.
  const sending = useRef(false);
  const alive = useAlive();

  const sameStaff = useSameStaff(open);
  const create = useMutation({
    mutationFn: async (sent: FormValues) => {
      await sameStaff();
      return api.changeSets.create(formInput(sent));
    },
    onSuccess: async (made) => {
      void client.invalidateQueries({ queryKey: CHANGE_SETS_KEY });
      // Whoever went to another page in the meantime stays there.
      if (!alive.current) return;
      client.setQueryData(MADE_KEY, made.id);
      // The address of the filled form leaves the history: Back does not open it again.
      await navigate({ to: '/upgrades/change-sets', search: {}, replace: true });
      router.history.push(`/upgrades/change-sets/${encodeURIComponent(made.id)}`);
    },
    onError: (error, sent) => {
      sending.current = false;
      if (errorCode(error) === 'VALIDATION') {
        setErrors(serverErrors(issuesOf(error), sent.items));
        setSaveRefused(true);
      }
    },
  });

  const wanted = search.new === 1 && mayWrite;
  const reset = create.reset;
  // Opened by an effect of its own turn: what has the focus now gets it back when the form closes.
  useEffect(() => {
    if (!wanted) {
      setOpen(false);
      return;
    }
    // Opened by its address: nothing has the focus, so the page's title takes it.
    if (document.activeElement === null || document.activeElement === document.body) {
      document.querySelector<HTMLElement>('[data-slot="page-title"]')?.focus();
    }
    const initial = formDefaults();
    setValues(initial);
    setOpened(initial);
    setErrors({});
    sending.current = false;
    reset();
    setOpen(true);
  }, [wanted]);

  const submit = () => {
    // After Cancel the drawer is still drawn while it fades: `wanted` holds a click there.
    if (!wanted || sending.current) return;
    const found = checkForm(values);
    setErrors(found);
    setSaveRefused(true);
    create.reset();
    if (Object.keys(found).length > 0) return;
    sending.current = true;
    create.mutate(values);
  };

  const problem =
    saveRefused && Object.keys(errors).length > 0
      ? t('pageParts.issue.check')
      : create.error === null
        ? null
        : errorCode(create.error) === 'VALIDATION'
          ? t('pageParts.issue.unknown')
          : t(issueText('changeSets', create.error).problem ?? []);

  return (
    <ChangeSetsView
      list={{
        data: list.data
          ? sets.map((x) => ({
              id: x.id,
              name: x.name,
              operations: x.ops.length,
              createdBy: staffName(x.createdBy),
              createdAt: x.createdAt,
              href: `/upgrades/change-sets/${encodeURIComponent(x.id)}`,
            }))
          : undefined,
        error: list.error,
        // A page that could not be added is said at its button.
        isError: list.isError && !list.isFetchNextPageError,
        refetch: list.refetch,
      }}
      more={
        list.hasNextPage
          ? {
              busy: list.isFetchingNextPage,
              failed: list.isFetchNextPageError,
              onLoad: () => void list.fetchNextPage(),
            }
          : null
      }
      onNew={
        mayWrite ? () => void navigate({ to: '/upgrades/change-sets', search: { new: 1 } }) : null
      }
      readOnly={mayWrite ? null : t('permissions.templates.write.label')}
      form={
        mayWrite
          ? {
              open,
              values,
              errors,
              onChange: (patch, fields, raised) => {
                setValues((now) => ({ ...now, ...patch(now) }));
                setErrors((now) => ({
                  ...Object.fromEntries(Object.entries(now).filter(([id]) => !fields.includes(id))),
                  ...raised,
                }));
                if (raised) setSaveRefused(false);
                if (!create.isPending && create.error !== null) create.reset();
              },
              problem,
              busy: create.isPending,
              dirty: JSON.stringify(values) !== JSON.stringify(opened),
              onSubmit: submit,
              onClose: () =>
                void navigate({ to: '/upgrades/change-sets', search: {}, replace: true }),
            }
          : null
      }
      onNavigate={(href) => router.history.push(href)}
    />
  );
}
