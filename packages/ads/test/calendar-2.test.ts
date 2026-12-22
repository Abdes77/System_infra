// The calendar against `localDay`, the other six zones of Q41.109 (see `calendar.test.ts`).
import { againstLocalDay, ZONES } from './calendar-zones.ts';

againstLocalDay(ZONES.slice(6));
