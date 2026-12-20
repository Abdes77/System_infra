-- The mode of the workspace's design (owner's mockup 28, Settings, Design): `light` or `dark` fixes
-- the mode the pack is shown in; null shows the pack in its own `appearance`. Additive: the column
-- is new and nullable, so every existing row keeps its meaning. It counts, like `pack`, only while
-- the tenant has the feature `design.packs` (`designChoiceOf` in packages/server/src/design.ts).
-- The table's grants and its protection (`tenant_fn.protect`, migration 0060) cover the column.
alter table tenant.design_settings add column mode text null;
alter table tenant.design_settings
  add constraint design_settings_mode_check check (mode in ('light', 'dark'));
