-- B2B, step 3: the second barrier and the append-only audit trail.
--
-- Row-level security: a tenant table only shows rows of the organization named in the
-- transaction-local setting app.org_id (set by withTenant() in src/lib/tenancy.ts). System jobs
-- (reminder worker, migrations) set app.rls_bypass = 'on' through withSystem(). Outside both, a
-- query sees nothing. FORCE makes the rules apply to the table owner too; the application's
-- database role must NOT be a superuser (superusers always bypass RLS). See docs/adr/0003.

CREATE FUNCTION filrouge_tenant_visible(org_id TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE AS $$
  SELECT current_setting('app.rls_bypass', true) = 'on'
      OR (org_id IS NOT NULL AND org_id = nullif(current_setting('app.org_id', true), ''))
$$;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['Note', 'Reminder', 'AuditEvent', 'OrganizationKey', 'Site', 'Asset', 'Coverage', 'Deadline', 'InterventionRequest', 'Document']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (filrouge_tenant_visible("organizationId")) WITH CHECK (filrouge_tenant_visible("organizationId"))',
      t);
  END LOOP;
END $$;

-- A reminder is about a note or about a deadline.
ALTER TABLE "Reminder" ADD CONSTRAINT "Reminder_subject_check" CHECK ("noteId" IS NOT NULL OR "deadlineId" IS NOT NULL);

-- R13: the business audit trail is append-only, for everyone including the owner. The only delete
-- allowed is the purge of a whole organization (R14), which sets app.org_purge = 'on'.
CREATE FUNCTION filrouge_audit_event_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.org_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'AuditEvent is append-only (% refused)', TG_OP USING ERRCODE = 'insufficient_privilege';
END $$;

CREATE TRIGGER audit_event_no_update BEFORE UPDATE ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION filrouge_audit_event_immutable();
CREATE TRIGGER audit_event_no_delete BEFORE DELETE ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION filrouge_audit_event_immutable();
CREATE TRIGGER audit_event_no_truncate BEFORE TRUNCATE ON "AuditEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION filrouge_audit_event_immutable();
