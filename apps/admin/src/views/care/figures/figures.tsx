// The platform's figures on the start page (QU19.3): one call of `fleet.overview`, made when the
// strip is drawn, beside the list and never before it. The list draws it only for a role with
// `fleet.read`, and loads it lazily, so none of it is in the first load. `figures-view.tsx` draws.
import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { api } from '../../../api';
import { type FigureLinks, FiguresView } from './figures-view';

const LINKS: FigureLinks = {
  ok: '/tenants?health=ok',
  watch: '/tenants?health=watch',
  bad: '/tenants?health=bad',
  critical: '/alerts?severity=critical',
  warning: '/alerts?severity=warning',
  info: '/alerts?severity=info',
  // The isolation checks stand on the alerts page.
  isolation: '/alerts',
};

export function FleetFigures() {
  const router = useRouter();
  const overview = useQuery({
    queryKey: ['fleet', 'overview'],
    queryFn: () => api.fleet.overview(),
  });
  return (
    <div data-care-page="care-page:figures">
      <FiguresView
        overview={overview}
        links={LINKS}
        onNavigate={(href) => router.history.push(href)}
      />
    </div>
  );
}
