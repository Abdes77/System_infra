-- The alarms of advertising (track TADS, autobuild/SPEC.md Q41.1183, step TADSS05d): the closed list of
-- codes that `platform_api.ads_alarm_note` counts for an advertising platform grows from `wrong_account`
-- to the codes of the tracks TADS, TADP, TADA and TADI, and the platform `all` stands for an alarm that
-- has no single platform, such as `ceiling` and `exposure`. Every row there is stays valid.
-- Both checks start from their text in 4173. Under `stripe` the codes stay exactly those of prepaid
-- advertising money, which no other platform takes. The function is not touched: its last body is that of
-- 4173.
-- The codes are the list ADS_ALARM_CODES of packages/db/src/ads-lists.ts, compared with this check by
-- packages/db/test/ads-alarm-codes.test.ts. A later migration that writes one of these checks anew starts
-- from this text and keeps both lists.
alter table platform.ads_alarms add constraint ads_alarms_platform_check_new
  check (platform in ('google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon', 'all', 'stripe'))
  not valid;
alter table platform.ads_alarms validate constraint ads_alarms_platform_check_new;
alter table platform.ads_alarms drop constraint ads_alarms_platform_check;
alter table platform.ads_alarms
  rename constraint ads_alarms_platform_check_new to ads_alarms_platform_check;

alter table platform.ads_alarms add constraint ads_alarms_code_check_new
  check (case when platform = 'stripe'
    then code in ('invoice_mismatch', 'paid_without_money', 'refund_failed', 'dispute',
                  'fee_missing', 'share_open')
    else code in ('wrong_account', 'our_mistake', 'created_twice', 'gave_up', 'pause_failed',
                  'breaker', 'over_limit', 'changed_outside', 'ceiling', 'exposure', 'billing',
                  'policy', 'lost_access', 'feature_off_running', 'cap_failed', 'too_large',
                  'place_unclear', 'rule_note', 'rule_last_ad', 'brief_incomplete', 'plan_invalid',
                  'plan_waiting', 'budget_unreadable', 'change_stuck', 'account_malformed',
                  'booking_late', 'refund_left', 'fees_unread', 'scope_lost', 'leads_unbound',
                  'leads_waiting', 'leads_behind', 'leads_no_access', 'leads_maybe_lost',
                  'lead_missing', 'lead_unreadable', 'lead_foreign') end)
  not valid;
alter table platform.ads_alarms validate constraint ads_alarms_code_check_new;
alter table platform.ads_alarms drop constraint ads_alarms_code_check;
alter table platform.ads_alarms rename constraint ads_alarms_code_check_new to ads_alarms_code_check;
