-- The figures of the queue for the staff side's background role (docs/contracts/tenancy.md §1.7, §5.5;
-- track T12H, merge of main 4321c84b0). Main's 3011 shows the pointers of `jobs.due` inside the figures'
-- functions only to a session that signed in as `erp_client` or `erp_admin`. The staff side reaches a
-- tenant database as `erp_ops` too, and would read "no pointer" without an error: an empty queue. So
-- the policy knows its login as well. It gives no right: who may run the functions is a grant, which
-- `erp_ops` holds as the role it follows, and in state B of `staff_reach.record` it alone. A session of
-- `erp_migrator` itself still sees none.
--
-- The logins stand here by name because the policy compares the login of a session. Both of the staff
-- side are named: in state A a process may come as either.
alter policy due_figures on jobs.due
  using (session_user in ('erp_client', 'erp_admin', 'erp_ops'));
