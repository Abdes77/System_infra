-- Meeting scheduling (track TSCH2, design part 37 M3 and 3, Q37.51): the tenant's connected
-- calendar, one row (one calendar per tenant, its busy time counts for every slot).
-- `connection_id` is the integration connection of a `google_calendar` or `microsoft_calendar`
-- connector, which holds the tokens; `calendar_id` is null until a calendar is chosen;
-- `busy_cache` is the calendar's busy time from `busy_from` to `busy_until`, spans only:
-- `[{"start": "<ISO UTC>", "end": "<ISO UTC>"}]`. The last two checks refuse anything else in it,
-- so an event's title, place or people cannot be stored (Q37.55). A tenant restore keeps this row
-- (restore kind `keep`): it never rewinds the live link or the cache of the outside calendar.
create table tenant.schedule_calendars (
  tenant_id uuid not null,
  connection_id uuid not null,
  provider text not null,
  calendar_id text,
  time_zone text,
  busy_cache jsonb not null default '[]',
  busy_from timestamptz,
  busy_until timestamptz,
  synced_at timestamptz,
  error_code text,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id),
  constraint schedule_calendars_provider_check
    check (provider in ('google_calendar', 'microsoft_calendar')),
  constraint schedule_calendars_calendar_id_len check (char_length(calendar_id) <= 500),
  constraint schedule_calendars_time_zone_len check (char_length(time_zone) <= 64),
  constraint schedule_calendars_error_code_check check (error_code ~ '^[a-z0-9_]{1,64}$'),
  constraint schedule_calendars_busy_cache_array check (jsonb_typeof(busy_cache) = 'array'),
  constraint schedule_calendars_busy_cache_size
    check (octet_length(busy_cache::text) <= 262144),
  constraint schedule_calendars_busy_window_check check (busy_until > busy_from),
  constraint schedule_calendars_busy_cache_objects
    check (not jsonb_path_exists(busy_cache, '$[*].type() ? (@ != "object")')),
  constraint schedule_calendars_busy_cache_spans check (not jsonb_path_exists(busy_cache, '$[*] ? (
    exists(@.keyvalue() ? (@.key != "start" && @.key != "end"))
    || @.start.type() != "string" || @.end.type() != "string"
    || !(@.start like_regex "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}([.][0-9]{1,6})?)?Z$")
    || !(@.end like_regex "^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}([.][0-9]{1,6})?)?Z$")
  )'))
);
select tenant_fn.protect('tenant.schedule_calendars');
