// A row of figures (label, value, note), each its own card. A figure with an address is one link
// around the whole card; a plain click goes to the app's router through `onNavigate`, every other
// click (new tab, another site) stays with the browser.
import { useTranslation } from '@erp/i18n';
import { cn, inAppHref } from '@erp/ui';
import { Icon, type IconName } from '../icon';

export type FigureTone = 'good' | 'warning' | 'bad';

export interface Figure {
  key: string;
  /** Already translated, as `note`. */
  label: string;
  /** Already formatted. */
  value: string;
  note?: string;
  href?: string;
  tone?: FigureTone;
}

export interface FigureStripProps {
  /** Names the list for screen readers. */
  label: string;
  figures: readonly Figure[];
  /** Opens the `href` of a figure in the app; without it the browser follows the link. */
  onNavigate?: (href: string) => void;
}

const TONE: Record<FigureTone, { icon: IconName; className: string }> = {
  good: { icon: 'check', className: 'text-muted-foreground' },
  warning: { icon: 'warning', className: 'text-foreground' },
  bad: { icon: 'cross', className: 'text-destructive' },
};

const CARD = 'flex h-full min-h-11 flex-col gap-1 rounded-xl border bg-card p-4';

export function FigureStrip({ label, figures, onNavigate }: FigureStripProps) {
  const { t } = useTranslation('admin');
  return (
    <ul
      aria-label={label}
      className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] gap-3 p-0"
    >
      {figures.map((figure) => {
        const { href, tone } = figure;
        // The spaces keep the parts apart in the name of the link, which is all of its text.
        const content = (
          <>
            <span className="text-[13px] text-muted-foreground wrap-anywhere">{figure.label}</span>{' '}
            <span className="text-3xl font-bold tabular-nums wrap-anywhere">{figure.value}</span>{' '}
            {tone ? (
              <span
                data-slot="figure-tone"
                className={'flex items-center gap-1 text-xs font-medium'}
              >
                <Icon name={TONE[tone].icon} className={cn('size-3.5', TONE[tone].className)} />
                {t(`careParts.tone.${tone}`)}
              </span>
            ) : null}{' '}
            {figure.note ? (
              <span className="text-xs text-muted-foreground wrap-anywhere">{figure.note}</span>
            ) : null}
          </>
        );
        return (
          <li key={figure.key} data-figure={figure.key} data-tone={tone}>
            {href === undefined ? (
              <div className={CARD}>{content}</div>
            ) : (
              <a
                href={href}
                onClick={(event) => {
                  if (!onNavigate || inAppHref(event) === null) return;
                  event.preventDefault();
                  onNavigate(href);
                }}
                className={cn(
                  CARD,
                  'text-inherit no-underline outline-none hover:bg-accent focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50',
                )}
              >
                {content}
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}
