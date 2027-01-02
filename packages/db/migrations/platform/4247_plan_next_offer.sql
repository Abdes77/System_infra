-- What a company can go on with after its plan has ended (track TOF3, step TOF3S09; requirement Q42.306).
-- Two columns, both empty for everybody; what they mean is in 6190.

alter table platform.plans add column next_family uuid;
comment on column platform.plans.next_family is
  'The family of the offer a company on this plan can go on with once its plan has ended; null: none.';

alter table platform.tenant_billing add column left_subscriptions text[];
comment on column platform.tenant_billing.left_subscriptions is
  'The ids of its subscriptions, all of them over, when it went on with an offer after its plan; null: it did not.';
