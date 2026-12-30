-- The photos of a checklist (docs/design/part-50.md section 4, track TPREP1): one row per photo of an
-- item, added by a person or through a link. `file_id` is the row of tenant.file_objects with the
-- picture as it was taken, which belongs to this one photo. `small_file_id` is the small picture the
-- report prints: null while it is not made yet, then set once, also on a locked checklist. Neither
-- has a foreign key, as no file id in this schema has one. A photo is never replaced: staff set it
-- aside with a reason, and it stays.
create table tenant.checklist_photos (
  tenant_id uuid not null,
  id uuid not null,
  checklist_id uuid not null,
  item_key text not null,
  file_id uuid not null,
  small_file_id uuid,
  position int not null,
  taken_at timestamptz,
  added_at timestamptz not null default now(),
  added_by uuid,
  link_id uuid,
  set_aside_by uuid,
  set_aside_at timestamptz,
  set_aside_reason text,
  primary key (tenant_id, id),
  constraint checklist_photos_checklist_fkey
    foreign key (tenant_id, checklist_id) references tenant.checklists (tenant_id, id),
  constraint checklist_photos_item_key_check check (item_key ~ '^[a-z][a-z0-9_]{0,39}$'),
  constraint checklist_photos_position_min check (position >= 0),
  constraint checklist_photos_by_check check (added_by is null or link_id is null),
  constraint checklist_photos_set_aside_check check (
    (set_aside_at is null) = (set_aside_reason is null)
    and (set_aside_by is null or set_aside_at is not null)),
  constraint checklist_photos_set_aside_reason_len
    check (char_length(set_aside_reason) between 1 and 2000)
);
create unique index checklist_photos_file_key on tenant.checklist_photos (tenant_id, file_id);
create index checklist_photos_checklist_idx
  on tenant.checklist_photos (tenant_id, checklist_id, position, id);
select tenant_fn.protect('tenant.checklist_photos');
create trigger checklist_photos_guard
  before insert or update or delete on tenant.checklist_photos
  for each row execute function tenant_fn.checklist_part_guard();
