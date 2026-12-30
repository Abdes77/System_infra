-- Kinds of layer (track TIP8, docs/design/part-48.md 3.1, Q48.801). Additive; no function of an
-- earlier migration changes, and `template_version` and `latest_template` answer what they answered.
--
-- `platform.templates.kind`: what a template is. `base`: the layer a workspace starts from; `module`: a
--   part that is added to it; `pack`: the words, options and neutral values of one kind of business.
--   Every row that exists is a `base`, by the default. A key stays unique over all kinds.
-- `archived_at`: no longer handed out. `offered_to`: who may choose it, `staff` or `all`. Both are for
--   the staff app; no function of `platform_api` gives them away.
-- `platform.template_versions.manifest`: the checked `module.json` of a module, or the `when` of a base.
--   `pack`: the document of a pack. What may stand where depends on the kind, which is in the other
--   table, so triggers keep it and no check constraint.
--
-- All defaults are constants, so no row is rewritten and the standby gets the same values. The two new
-- document columns stay null on every row that exists, which is right for a base: no online step.
-- The runner sets `lock_timeout` for the file (packages/db/src/migrate.ts), as for every other.

alter table platform.templates
  add column kind text not null default 'base'
    constraint templates_kind_check check (kind in ('base', 'module', 'pack')),
  add column archived_at timestamptz,
  add column offered_to text not null default 'staff'
    constraint templates_offered_to_check check (offered_to in ('staff', 'all'));

-- An object or nothing: a JSON `null` is no manifest, and must not pass for one when it is published.
alter table platform.template_versions
  add column manifest jsonb
    constraint template_versions_manifest_check check (jsonb_typeof(manifest) = 'object'),
  add column pack jsonb
    constraint template_versions_pack_check check (jsonb_typeof(pack) = 'object');

-- What a version may hold by the kind of its template. A draft may still lack its manifest or its pack;
-- a published version may not. The template's row is locked against a change of its kind until the
-- transaction ends (`for share`), so a kind that changes at the same moment is seen here, or waits and
-- sees this version (`templates_kind_guard`). A template that is not there is left to the foreign key.
--
-- `template_versions_published_guard` (0002) compares no columns: it refuses every update and delete of
-- a published row, so it covers the new columns as it stands. This trigger's name comes after that
-- one's, because triggers run by name: a change of a published row gets that guard's answer.
create function platform.template_versions_shape_guard() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
declare
  v_kind pg_catalog.text;
begin
  select t.kind into v_kind from platform.templates t where t.id = new.template_id for share;
  if new.pack is not null and v_kind <> 'pack' then
    raise exception 'a pack document stands only on a template of kind pack'
      using errcode = 'check_violation';
  end if;
  if new.manifest is not null and v_kind = 'pack' then
    raise exception 'a template of kind pack has no manifest' using errcode = 'check_violation';
  end if;
  if new.status = 'published' then
    if v_kind = 'module' and new.manifest is null then
      raise exception 'a published version of a module needs its manifest'
        using errcode = 'check_violation';
    end if;
    if v_kind = 'pack' and new.pack is null then
      raise exception 'a published version of a pack needs its pack document'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end
$fn$;
create trigger template_versions_shape_guard
  before insert or update on platform.template_versions
  for each row execute function platform.template_versions_shape_guard();

-- The kind is settled with the first published version. Before that it may change, unless a draft holds
-- what the new kind may not have.
create function platform.templates_kind_guard() returns pg_catalog.trigger
language plpgsql
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if exists (
    select 1 from platform.template_versions v
     where v.template_id = old.id and v.status = 'published'
  ) then
    raise exception 'the kind of a template with a published version cannot be changed'
      using errcode = 'restrict_violation';
  end if;
  if exists (
    select 1 from platform.template_versions v
     where v.template_id = old.id
       and ((v.pack is not null and new.kind <> 'pack')
            or (v.manifest is not null and new.kind = 'pack'))
  ) then
    raise exception 'a draft of the template holds what the new kind may not have'
      using errcode = 'check_violation';
  end if;
  return new;
end
$fn$;
create trigger templates_kind_guard
  before update on platform.templates
  for each row when (old.kind is distinct from new.kind)
  execute function platform.templates_kind_guard();

-- ---- how the app reads layers ----
-- Platform data only: no tenant id goes in or comes out, and the answer is the same for every caller.
-- Drafts, `archived_at` and `offered_to` never leave the two functions.

-- The published versions a list of pins names, one row for each different pin that exists.
-- `p_pins` is an array of at most 40 `{ templateId, version }`, a uuid as text and a whole number.
-- More entries, the same one twice included: TOO_MANY_PINS, never a cut answer. Anything else:
-- INVALID_PINS. Both texts are fixed and repeat nothing of the input. The `case` keeps the order of
-- the questions, so no cast meets a value it cannot read.
create function platform_api.layer_versions(p_pins pg_catalog.jsonb)
returns table (
  template_id pg_catalog.uuid, version pg_catalog.int4, kind pg_catalog.text, key pg_catalog.text,
  doc pg_catalog.jsonb, manifest pg_catalog.jsonb, pack pg_catalog.jsonb,
  published_at pg_catalog.timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
begin
  if p_pins is null or jsonb_typeof(p_pins) <> 'array' then
    raise exception 'INVALID_PINS';
  end if;
  if jsonb_array_length(p_pins) > 40 then
    raise exception 'TOO_MANY_PINS';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_pins) as e(pin)
     where case
             when jsonb_typeof(e.pin) <> 'object' then true
             when jsonb_typeof(e.pin->'templateId') is distinct from 'string' then true
             when jsonb_typeof(e.pin->'version') is distinct from 'number' then true
             when e.pin - 'templateId' - 'version' <> jsonb_build_object() then true
             when e.pin->>'templateId'
                  !~ '^[0-9A-Fa-f]{8}-([0-9A-Fa-f]{4}-){3}[0-9A-Fa-f]{12}$' then true
             when (e.pin->'version')::pg_catalog.numeric
                  not between -2147483648 and 2147483647 then true
             else (e.pin->'version')::pg_catalog.numeric
                  <> trunc((e.pin->'version')::pg_catalog.numeric)
           end
  ) then
    raise exception 'INVALID_PINS';
  end if;
  return query
    with pins as materialized (
      select distinct (e.pin->>'templateId')::pg_catalog.uuid as template_id,
             (e.pin->'version')::pg_catalog.int4 as version
        from jsonb_array_elements(p_pins) as e(pin)
    )
    select v.template_id, v.version, t.kind, t.key, v.doc, v.manifest, v.pack, v.published_at
      from pins p
      join platform.template_versions v
        on v.template_id = p.template_id and v.version = p.version and v.status = 'published'
      join platform.templates t on t.id = v.template_id;
end
$fn$;

-- `latest_template` with the kind, the manifest and the pack: the highest published version of the
-- template with that key. An unknown key, or drafts only: no row.
create function platform_api.latest_layer(p_key pg_catalog.text)
returns table (
  template_id pg_catalog.uuid, version pg_catalog.int4, kind pg_catalog.text, key pg_catalog.text,
  doc pg_catalog.jsonb, manifest pg_catalog.jsonb, pack pg_catalog.jsonb,
  published_at pg_catalog.timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select v.template_id, v.version, t.kind, t.key, v.doc, v.manifest, v.pack, v.published_at
    from platform.templates t
    join platform.template_versions v on v.template_id = t.id and v.status = 'published'
   where t.key = p_key
   order by v.version desc
   limit 1
$fn$;

revoke all on function platform_api.layer_versions(pg_catalog.jsonb) from public;
revoke all on function platform_api.latest_layer(pg_catalog.text) from public;
grant execute on function platform_api.layer_versions(pg_catalog.jsonb) to erp_client, erp_admin;
grant execute on function platform_api.latest_layer(pg_catalog.text) to erp_client, erp_admin;
