-- Until when a staff user may enrol an authenticator with the emailed code alone (keeper repairs 16,
-- docs/design/part-12.md 2.4). Additive: one column of `staff."user"`.
--
-- Three days from now for the staff users there are, and by default for a new one, so a row
-- written without the column has its days too. The server gives the days anew when a manager opens
-- the enrolment again and when `pnpm staff:owner` runs (`STAFF_ENROL_DAYS`,
-- packages/server-admin/src/auth/enrolment.ts).
--
-- Filled by the `update`, not by the default, so a standby gets the same times (`pnpm
-- check:migrations`). Grants: none here; the column falls under the table's (0001 and 0006:
-- `erp_admin` through the default privileges, `erp_client` nothing).
alter table staff."user" add column enrol_until timestamptz;
update staff."user" set enrol_until = now() + interval '3 days';
alter table staff."user" alter column enrol_until set default now() + interval '3 days';
