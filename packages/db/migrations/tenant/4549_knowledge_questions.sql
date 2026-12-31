-- The questions the platform still has about the business (track TWS11, docs/design/part-45.md,
-- Q45.1108, Q45.1111): what the website does not say, or says in two ways. One row per question
-- (`key`, such as `profile.phone`), whatever module asks (`asked_for`), so nothing is asked twice.
-- `choices` holds the values that pages gave when they differ, `answer` what the tenant said: there
-- exactly while the question is `answered`. `skipped`: it does not apply, or its pages agree by now;
-- `answered_at` and `answered_by` are set only when a person closed it.
create table tenant.knowledge_questions (
  tenant_id uuid not null,
  id uuid not null,
  key text not null,
  asked_for text not null,
  state text not null default 'open',
  choices jsonb,
  answer jsonb,
  answered_at timestamptz,
  answered_by uuid,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, id),
  constraint knowledge_questions_key_check
    check (char_length(key) <= 64 and key ~ '^[a-z][A-Za-z0-9_.]*$'),
  constraint knowledge_questions_asked_for_len check (char_length(asked_for) between 1 and 64),
  constraint knowledge_questions_state_check check (state in ('open', 'answered', 'skipped')),
  constraint knowledge_questions_choices_list
    check (case when jsonb_typeof(choices) = 'array' then jsonb_array_length(choices) <= 5
                else choices is null end),
  constraint knowledge_questions_choices_size check (octet_length(choices::text) <= 16384),
  constraint knowledge_questions_answer_size check (octet_length(answer::text) <= 16384),
  constraint knowledge_questions_answer_state check ((answer is not null) = (state = 'answered')),
  constraint knowledge_questions_version_check check (version >= 1)
);
create unique index knowledge_questions_key_idx on tenant.knowledge_questions (tenant_id, key);
select tenant_fn.protect('tenant.knowledge_questions');
