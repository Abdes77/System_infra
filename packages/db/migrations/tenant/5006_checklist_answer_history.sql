-- Earlier and other answers of a checklist (docs/design/part-50.md sections 4 and 6.2, track TPREP1):
-- one row per answer that is not the present one, so that nothing anybody typed is lost. `why`:
-- `replaced` by a later one, `not_chosen` of two, or a `third` beside two that already disagree.
-- Rows are only added and go with their checklist, so neither app role may update one.
-- The number the answer had is `answer_version`, never `version`: a restore raises every whole-number
-- column `version` outside a primary key, and would give the whole history one number.
create table tenant.checklist_answer_history (
  tenant_id uuid not null,
  id uuid not null,
  checklist_id uuid not null,
  item_key text not null,
  answer_version int not null,
  state text,
  value jsonb,
  note text,
  answered_by uuid,
  link_id uuid,
  answered_at timestamptz not null,
  why text not null,
  at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint checklist_answer_history_checklist_fkey
    foreign key (tenant_id, checklist_id) references tenant.checklists (tenant_id, id),
  constraint checklist_answer_history_item_key_check check (item_key ~ '^[a-z][a-z0-9_]{0,39}$'),
  constraint checklist_answer_history_answer_version_min check (answer_version >= 1),
  constraint checklist_answer_history_state_check
    check (state in ('ok', 'remark', 'fail', 'not_applicable')),
  constraint checklist_answer_history_value_check check (jsonb_typeof(value) <> 'null'),
  constraint checklist_answer_history_value_size check (octet_length(value::text) <= 32768),
  constraint checklist_answer_history_note_len check (char_length(note) <= 2000),
  constraint checklist_answer_history_by_check check (answered_by is null or link_id is null),
  constraint checklist_answer_history_why_check
    check (why in ('replaced', 'not_chosen', 'third'))
);
create index checklist_answer_history_item_idx
  on tenant.checklist_answer_history (tenant_id, checklist_id, item_key, at, id);
select tenant_fn.protect('tenant.checklist_answer_history');
revoke update on tenant.checklist_answer_history from erp_client, erp_admin;
create trigger checklist_answer_history_guard
  before insert or update or delete on tenant.checklist_answer_history
  for each row execute function tenant_fn.checklist_part_guard();
