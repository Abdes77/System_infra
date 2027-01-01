// The drawer of a waiting version: what was found and where, and everything it says, by page.
// Everything comes by props (QU19.20). All of the version is the company's own, and it may be
// hostile: text alone, no link to press, no picture to load.
import type { StaffSiteLook } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button, cn, Sheet, SheetContent, SheetDescription, SheetTitle } from '@erp/ui';
import { type ReactNode, useRef } from 'react';
import { PageState, TOUCH } from '../../../views/page-parts';
import { type Read, Stale, Told, type ToldMessage } from '../../catalogue/parts';
import { kindOf } from '../words';
import { Findings } from './site-view';

export function LookDrawer({
  open,
  onClose,
  look,
  failed,
  told,
  onClear,
  children,
}: {
  open: boolean;
  onClose: () => void;
  look: Read<StaffSiteLook>;
  /** Why it could not be read, in words. */
  failed: string;
  told: ToldMessage | null;
  onClear: (shown: StaffSiteLook) => void;
  /** The question of "Clear", which lies over the drawer. */
  children: ReactNode;
}) {
  const { t } = useTranslation('admin');
  /** What had the focus when the drawer opened. */
  const opener = useRef<HTMLElement | null>(null);
  const shown = look.data;
  return (
    <Sheet open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <SheetContent
        showCloseButton={false}
        className={cn('w-full gap-0 bg-card sm:max-w-[640px]', TOUCH)}
        onOpenAutoFocus={() => {
          // Safari does not focus a clicked button: then nothing had the focus.
          const at = document.activeElement as HTMLElement | null;
          opener.current = at === document.body ? null : at;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const back = opener.current;
          // A cleared version has no button any more: the title of the page takes the focus.
          const to = back?.isConnected
            ? back
            : document.querySelector<HTMLElement>('[data-slot="page-title"]');
          to?.focus();
        }}
      >
        <div className="flex flex-col gap-0.5 border-b py-5 ps-6 pe-6">
          <SheetTitle className="m-0 text-lg font-bold">
            {shown ? t('sites.look.title', { number: shown.number }) : t('sites.look.titleLoading')}
          </SheetTitle>
          <SheetDescription className="m-0">{t('sites.look.logged')}</SheetDescription>
        </div>
        <div
          data-slot="look"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a box that scrolls must be reachable by keyboard
          tabIndex={0}
          className="min-h-0 flex-1 overflow-y-auto p-6 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset"
        >
          <div className="flex min-w-0 flex-col gap-4">
            <Told told={told} />
            <PageState query={look} ownNotice loading={t('sites.look.loading')} failed={failed}>
              {(data) => (
                <>
                  <Stale read={look} />
                  <Version look={data} />
                </>
              )}
            </PageState>
          </div>
        </div>
        <div className="flex flex-col gap-3 border-t px-6 py-4 text-sm">
          {shown?.cut ? (
            <p data-slot="cut" className="m-0 font-semibold">
              {t('sites.look.cut')}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {t('common:close')}
            </Button>
            {shown?.waits && !look.isError ? (
              <Button type="button" onClick={() => onClear(shown)}>
                {t('sites.act.clear.button')}
              </Button>
            ) : null}
          </div>
        </div>
        {children}
      </SheetContent>
    </Sheet>
  );
}

const TEXT = 'm-0 whitespace-pre-wrap wrap-anywhere';

function Version({ look }: { look: StaffSiteLook }) {
  const { t } = useTranslation('admin');
  /** Where something stands; `page` null is the name of the website and the company's details. */
  const page = (key: string | null) =>
    key === null ? (
      t('sites.look.details')
    ) : (
      <>
        {t('sites.look.page')} <bdi>{key}</bdi>
      </>
    );
  const section = (id: string | null) =>
    id === null ? null : (
      <>
        {' \u00b7 '}
        {t('sites.look.section')} <bdi>{id}</bdi>
      </>
    );
  return (
    <div className="flex min-w-0 flex-col gap-5 text-sm">
      {look.waits ? null : (
        <p role="note" className="m-0 font-semibold">
          {t('sites.look.cleared')}
        </p>
      )}
      <section className="flex flex-col gap-2">
        <h3 className="m-0 text-sm font-bold">{t('sites.look.flagged')}</h3>
        <Findings codes={look.codes} />
      </section>
      <section data-slot="look-findings" className="flex min-w-0 flex-col gap-2">
        <h3 className="m-0 text-sm font-bold">{t('sites.look.today')}</h3>
        {look.findings === null ? (
          <p className="m-0 font-semibold">{t('sites.look.todayFailed')}</p>
        ) : look.findings.length === 0 ? (
          <p className="m-0">{t('sites.look.todayNothing')}</p>
        ) : (
          <>
            <p className="m-0">{t('sites.look.shared')}</p>
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {look.findings.map((finding, at) => (
                <li key={at} className="flex min-w-0 flex-col gap-1 rounded-lg border p-3">
                  <span className="font-semibold">
                    {t(`sites.finding.${kindOf(finding.code)}`)}
                  </span>
                  <span className="text-muted-foreground wrap-anywhere">
                    {page(finding.page)}
                    {section(finding.section)}
                  </span>
                  <p dir="auto" className={TEXT}>
                    {finding.text}
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
      <section data-slot="look-pages" className="flex min-w-0 flex-col gap-3">
        <h3 className="m-0 text-sm font-bold">{t('sites.look.everything')}</h3>
        {look.pages.map((one) => (
          <div key={one.key ?? ''} className="flex min-w-0 flex-col gap-2 border-t pt-3">
            <h4 className="m-0 text-sm font-semibold wrap-anywhere">{page(one.key)}</h4>
            {one.texts.map((piece, at) => (
              <div key={at} className="min-w-0">
                {piece.section === null || piece.section === one.texts[at - 1]?.section ? null : (
                  <p className="m-0 text-[13px] text-muted-foreground wrap-anywhere">
                    {t('sites.look.section')} <bdi>{piece.section}</bdi>
                  </p>
                )}
                <p dir="auto" className={TEXT}>
                  {piece.text}
                </p>
              </div>
            ))}
            {one.links.length === 0 ? null : (
              <>
                <p className="m-0 text-[13px] text-muted-foreground">{t('sites.look.links')}</p>
                <ul className="m-0 flex flex-col gap-1 ps-5">
                  {one.links.map((link, at) => (
                    <li key={at} className="wrap-anywhere">
                      <bdi dir="ltr">{link}</bdi>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        ))}
      </section>
    </div>
  );
}
