-- What strangers send to a website (track TWS8, docs/design/part-45.md section 4; autobuild/SPEC.md
-- Q45.803): one row per form, booking or order, stored before anything is done with it, once per
-- command, with how far it is. What the sender wrote stands in `answers` alone and can be emptied.
-- `answers` null: emptied. `person_keys`: hashes of the sender's e-mail and phone, emptied with them.
-- `lead_command_id`: set when this entry makes the lead, the command its record is created with.
create table tenant.site_entries (
  tenant_id uuid not null,
  id uuid not null,
  site_id uuid not null,
  version_id uuid not null,
  page_key text not null,
  section_id text not null,
  kind text not null,
  reference text,
  command_id uuid not null,                     -- the command of the sending's ticket
  answers jsonb,
  state text not null,
  suspect boolean not null,
  person_keys text[] not null,
  visitor_id uuid,
  landing text,
  consent text not null,
  type_id uuid,                                 -- the lead, with `record_id`
  record_id uuid,
  lead_command_id uuid,
  outcome_id uuid,
  error_code text,
  told_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint site_entries_site_fkey
    foreign key (tenant_id, site_id) references tenant.sites (tenant_id, id),
  constraint site_entries_command_key unique (tenant_id, command_id),
  constraint site_entries_page_key_len check (char_length(page_key) between 1 and 100),
  constraint site_entries_section_id_len check (char_length(section_id) between 1 and 100),
  constraint site_entries_kind_check check (kind in ('form', 'booking', 'order')),
  constraint site_entries_reference_len check (char_length(reference) between 1 and 100),
  constraint site_entries_answers_check check (jsonb_typeof(answers) = 'object'),
  constraint site_entries_answers_size check (octet_length(answers::text) <= 65536),
  constraint site_entries_state_check check (state in ('held', 'received', 'done', 'failed')),
  constraint site_entries_person_keys_count check (cardinality(person_keys) <= 2),
  -- By the count, so that one element cannot hold two keys, and a null shows as a sign.
  constraint site_entries_person_keys_hex check (
    array_to_string(person_keys, ',', '?') ~ case cardinality(person_keys)
      when 0 then '^$'
      when 1 then '^[0-9a-f]{64}$'
      else '^[0-9a-f]{64},[0-9a-f]{64}$'
    end),
  -- The keys can be guessed from an e-mail or a number: they stand only beside the plain values.
  constraint site_entries_keys_answers check (
    answers is not null or cardinality(person_keys) = 0),
  constraint site_entries_landing_len check (char_length(landing) <= 2000),
  constraint site_entries_consent_check check (consent in ('granted', 'denied', 'unknown')),
  -- Denied: a path and `utm_` values alone, as `cutLanding` makes it
  -- (packages/server/src/sites/visitor.ts).
  constraint site_entries_denied_landing check (
    consent <> 'denied' or landing ~ ('^/([^/?#[:space:]][^?#[:space:]]*)?'
      '([?][Uu][Tt][Mm]_[A-Za-z0-9_]{1,40}=[^&#[:space:]]*'
      '(&[Uu][Tt][Mm]_[A-Za-z0-9_]{1,40}=[^&#[:space:]]*)*)?$')),
  constraint site_entries_lead check ((type_id is null) = (record_id is null)),
  constraint site_entries_held_outcome check (outcome_id is null or state <> 'held'),
  constraint site_entries_error_code_check check (error_code ~ '^[a-z][a-z0-9_]{0,39}$'),
  -- An entry that ends without a lead keeps no trace of a visit.
  constraint site_entries_failed_trace check (
    state <> 'failed' or (consent = 'denied' and visitor_id is null and landing is null))
);
create index site_entries_created_idx on tenant.site_entries (tenant_id, created_at, id);
create index site_entries_record_idx on tenant.site_entries (tenant_id, type_id, record_id);
create index site_entries_visitor_idx on tenant.site_entries (tenant_id, visitor_id)
  where visitor_id is not null;
create index site_entries_received_idx on tenant.site_entries (tenant_id, state, created_at)
  where state = 'received';
-- None on `person_keys`: row security keeps the operators of arrays, which are not leakproof, out of
-- an index for the app's roles. A look by key reads the tenant's entries.
select tenant_fn.protect('tenant.site_entries');

-- The rules all the triggers of the websites share stand in 4502. The app's roles may add an entry,
-- delete it and move it on. This refuses them, for a row that is stored:
-- * another value in what names the sending, and anything but null or none in `answers` and
--   `person_keys`;
-- * `consent` away from `denied`, or to `granted`;
-- * a `visitor_id` that is not the one of the row, also where the row has none;
-- * in a row that is or becomes `denied`, a `landing` where there was none; and where it was `denied`
--   before, another one that is not a beginning of the old one (cutting twice can take its end off);
-- * the state `held` again, and of an entry that is `done` or `failed` another state and other ids
--   of a lead than null.
-- The checks above hold for everybody.
create function tenant_fn.site_entries_guard() returns trigger
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $fn$
begin
  if current_user = 'erp_migrator' then
    return new;
  end if;
  if (new.tenant_id, new.id, new.site_id, new.version_id, new.page_key, new.section_id, new.kind,
      new.reference, new.command_id, new.created_at)
     is distinct from
     (old.tenant_id, old.id, old.site_id, old.version_id, old.page_key, old.section_id, old.kind,
      old.reference, old.command_id, old.created_at)
     or (new.answers is not null and new.answers is distinct from old.answers)
     or (cardinality(new.person_keys) <> 0 and new.person_keys is distinct from old.person_keys)
     or (new.consent <> old.consent and (old.consent = 'denied' or new.consent = 'granted'))
     or (new.visitor_id is not null and new.visitor_id is distinct from old.visitor_id)
     or (new.consent = 'denied' and new.landing is not null
         and new.landing is distinct from old.landing and (
           old.landing is null
           or (old.consent = 'denied' and not starts_with(old.landing, new.landing))))
     or (new.state = 'held' and old.state <> 'held')
     or (old.state in ('done', 'failed') and (
          new.state <> old.state
          or (new.type_id is not null and new.type_id is distinct from old.type_id)
          or (new.record_id is not null and new.record_id is distinct from old.record_id)
          or (new.lead_command_id is not null
              and new.lead_command_id is distinct from old.lead_command_id))) then
    raise exception using errcode = '42501', message = 'SITE_ROW_FIXED';
  end if;
  return new;
end
$fn$;
create trigger site_entries_guard before update on tenant.site_entries
  for each row execute function tenant_fn.site_entries_guard();
