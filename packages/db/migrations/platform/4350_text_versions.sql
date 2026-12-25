-- The wordings of the platform's own mails (track TAB6, autobuild/SPEC.md Q43.603): a mail can be sent
-- in other words than the built-in ones without a deployment. `text_versions` keeps every wording
-- that was ever put into use, `texts_in_use` says for each group of texts which one is in use now;
-- with nothing stored, every mail has the words of the catalog.
--
-- Neither table names a tenant or holds a tenant's data: the words are the same for every company.
-- Only the staff process (erp_admin) writes. It adds a wording and never changes or deletes one, so
-- the words a mail was sent with stay known, and it moves the pointer of a group but never deletes
-- it. erp_client, whose process makes the mails, holds no right on the tables and reads the words in
-- use through the function below, which answers nothing else.

create table platform.text_versions (
  id uuid primary key,
  group_key text not null,
  -- Key of the catalog -> language -> text.
  texts jsonb not null,
  -- The check sum of the group and its texts: the same words are stored once.
  sha256 text not null,
  origin text not null,
  at timestamptz not null,
  constraint text_versions_group_sha256_key unique (group_key, sha256),
  -- What the pointer below refers to.
  constraint text_versions_group_id_key unique (group_key, id),
  constraint text_versions_group_key_check check (group_key ~ '^[a-z][a-z0-9_.]*$'),
  constraint text_versions_group_key_len check (char_length(group_key) <= 80),
  constraint text_versions_texts_check check (jsonb_typeof(texts) = 'object' and texts <> '{}'),
  constraint text_versions_texts_len check (octet_length(texts::text) <= 20000),
  constraint text_versions_sha256_check check (sha256 ~ '^[0-9a-f]{64}$'),
  constraint text_versions_origin_check check (origin in ('staff', 'ai'))
);

create table platform.texts_in_use (
  group_key text primary key,
  -- Null: the built-in words.
  version_id uuid,
  rev int not null default 1,
  updated_at timestamptz not null,
  constraint texts_in_use_group_key_check check (group_key ~ '^[a-z][a-z0-9_.]*$'),
  constraint texts_in_use_group_key_len check (char_length(group_key) <= 80),
  constraint texts_in_use_rev_check check (rev >= 1),
  -- Over both columns: a wording of another group cannot be put into use.
  constraint texts_in_use_version_fkey foreign key (group_key, version_id)
    references platform.text_versions (group_key, id)
);

-- erp_admin holds the table verbs through the default privileges of 0001.
revoke update, delete on platform.text_versions from erp_admin;
revoke delete on platform.texts_in_use from erp_admin;

-- The words in use, one row for each group that has a wording in use; a group with the built-in
-- words has no row. The same answer for every caller.
create function platform_api.texts_in_use()
returns table (
  group_key pg_catalog.text,
  version_id pg_catalog.uuid,
  texts pg_catalog.jsonb
)
language sql
stable
security definer
set search_path = pg_catalog, platform, pg_temp
as $fn$
  select u.group_key, v.id, v.texts
    from platform.texts_in_use u
    join platform.text_versions v on v.group_key = u.group_key and v.id = u.version_id
   order by u.group_key
$fn$;

revoke all on function platform_api.texts_in_use() from public;
grant execute on function platform_api.texts_in_use() to erp_client, erp_admin;
