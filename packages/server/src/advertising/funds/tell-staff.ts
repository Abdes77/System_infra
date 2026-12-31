/**
 * How an alarm of prepaid advertising money reaches a person (track TADY): the count behind the
 * fleet alerts `ads_funds_alarm` and `ads_funds_stranger`, which are mailed once and stand in the
 * staff app until the count is old. The line in the log names the ids; the error report comes on
 * top and may be cut off with the process. A code and ids, never an amount or a name.
 */
import { platformApi } from '@erp/db';
import { reportableError, throttledReport } from '@erp/jobs';
import { scrubError } from '../../adapters/scrub.ts';
import { reportError } from '../../middleware/report.ts';
import type { FundsAlarm } from './alarm.ts';

/** The listener of every process of the platform (`startFundsPort`). Never throws. */
export async function tellStaff(alarm: FundsAlarm): Promise<void> {
  const { code, tenantId } = alarm;
  console.error('advertising.funds.alarm', alarm);
  try {
    await platformApi().ads_alarm_note('stripe', tenantId, code);
  } catch (error) {
    console.error('advertising.funds.alarm_not_counted', { code, tenantId }, scrubError(error));
  }
  throttledReport(
    reportError,
    `advertising.funds:${tenantId}:${code}`,
    reportableError(null, `advertising.funds: ${code}`),
    { requestId: 'advertising.funds' },
  );
}
