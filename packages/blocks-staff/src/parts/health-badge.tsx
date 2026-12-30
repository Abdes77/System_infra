// The health of a customer as a word with a sign. Not measured is said, never drawn as healthy.
import { useTranslation } from '@erp/i18n';
import { Badge } from '@erp/ui';
import { Icon } from '../icon';

export type HealthState = 'ok' | 'watch' | 'bad' | 'unknown';

export interface HealthBadgeProps {
  state: HealthState | null;
}

// The words wear the text colour, only the sign and the edge `destructive`: in a dark design pack
// red text, and the badge's own `destructive`, are too faint to read.
const LOOK = {
  ok: { icon: 'check', variant: 'secondary', className: undefined },
  watch: { icon: 'warning', variant: 'outline', className: 'border-foreground' },
  bad: {
    icon: 'cross',
    variant: 'outline',
    className: 'border-destructive [&>svg]:text-destructive',
  },
  unknown: { icon: 'dash', variant: 'outline', className: 'border-dashed text-muted-foreground' },
} as const satisfies Record<HealthState, unknown>;

export function HealthBadge({ state }: HealthBadgeProps) {
  const { t } = useTranslation('admin');
  const health = state ?? 'unknown';
  const look = LOOK[health];
  return (
    <Badge data-health={health} variant={look.variant} className={look.className}>
      <Icon name={look.icon} />
      {t(`careParts.health.${health}`)}
    </Badge>
  );
}
