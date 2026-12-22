-- The platform's default design pack becomes `vanyre`, the owner's design (owner, 19 December
-- 2026: "the first and default design system available"; docs/DECISIONS.md, "Vanyre design pack").
-- A platform without a row, or whose row still names `default`, now names `vanyre`; a platform
-- whose staff chose another pack keeps it. Staff can still choose any pack with
-- `design.platformSet`, `default` included. Nothing else changes: without a row
-- `platform_api.design_default()` still answers `default`.
insert into platform.design_settings (id, pack, updated_at, updated_by)
values (true, 'vanyre', now(), null)
on conflict (id) do update
  set pack = excluded.pack, updated_at = excluded.updated_at, updated_by = null
  where platform.design_settings.pack = 'default';
