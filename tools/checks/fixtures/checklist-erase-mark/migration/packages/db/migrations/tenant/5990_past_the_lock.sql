-- A comment may name erp.checklist_removal.
select set_config('erp.checklist_removal', 'on', true);
-- Any case is the same setting, and two dashes in a string begin no comment.
select set_config('ERP.Checklist_Removal', 'on', true);
select '--', set_config('erp.checklist_removal', 'on', true);
