-- Repairs of 4330 after an independent reading (track TAB4, step TAB4S02a). The same for a tenant's own
-- proposals: 4333.

-- An answered proposal has its version. Without one it would block its subject for 30 days, and the
-- unique rule on `sha256` would not see it. A refused one may have none: no answer, or none that fits.
alter table platform.experiment_proposals add constraint experiment_proposals_version_check check (
  state in ('due', 'asking', 'refused') or (sha256 is not null and versions is not null)
);

-- The bound of `experiments.waived`, in place of at most 40 codes: a floor and a cap for each of 20
-- currencies are 40 codes already, and a proposal may have others beside them.
alter table platform.experiment_proposals drop constraint experiment_proposals_codes_len;
alter table platform.experiment_proposals add constraint experiment_proposals_codes_len check (
  octet_length(codes::text) <= 4096
);
