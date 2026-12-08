-- Planned tenant isolation: transaction-local claims + FORCE ROW LEVEL SECURITY.
-- Runtime must connect as the restricted planned_app role. neondb_owner is migration-only.
-- The app sets these GUCs only inside a single request transaction using set_config(..., true).

CREATE OR REPLACE FUNCTION public.app_user_id()
RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;

CREATE OR REPLACE FUNCTION public.app_family_id()
RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT NULLIF(current_setting('app.family_id', true), '')::uuid $$;

CREATE OR REPLACE FUNCTION public.app_member_id()
RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT NULLIF(current_setting('app.member_id', true), '')::uuid $$;

CREATE OR REPLACE FUNCTION public.app_member_role()
RETURNS text LANGUAGE sql STABLE
AS $$ SELECT NULLIF(current_setting('app.member_role', true), '') $$;

CREATE OR REPLACE FUNCTION public.app_auth_flow()
RETURNS text LANGUAGE sql STABLE
AS $$ SELECT NULLIF(current_setting('app.auth_flow', true), '') $$;

CREATE OR REPLACE FUNCTION public.app_signup_family_id()
RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT NULLIF(current_setting('app.signup_family_id', true), '')::uuid $$;

-- These SECURITY DEFINER predicates avoid RLS recursion when policies need to
-- establish whether a user/member belongs to the active family.
CREATE OR REPLACE FUNCTION public.app_user_in_family(p_user_id uuid, p_family_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT p_user_id IS NOT NULL AND p_family_id IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.family_members fm
    WHERE fm.user_id = p_user_id
      AND fm.family_id = p_family_id
      AND fm.deleted_at IS NULL
  )
$$;

CREATE OR REPLACE FUNCTION public.app_parent_in_family(p_user_id uuid, p_family_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT p_user_id IS NOT NULL AND p_family_id IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.family_members fm
    WHERE fm.user_id = p_user_id
      AND fm.family_id = p_family_id
      AND fm.role = 'parent'::public.member_role
      AND fm.deleted_at IS NULL
  )
$$;

CREATE OR REPLACE FUNCTION public.app_member_in_family(p_member_id uuid, p_family_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT p_member_id IS NOT NULL AND p_family_id IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.family_members fm
    WHERE fm.id = p_member_id
      AND fm.family_id = p_family_id
      AND fm.deleted_at IS NULL
  )
$$;

-- The only pre-context session lookup. It accepts a one-way token hash and
-- returns identity IDs only; all subsequent reads run under RLS in one transaction.
CREATE OR REPLACE FUNCTION public.resolve_planned_session(p_token_hash text)
RETURNS TABLE (
  session_id uuid,
  user_id uuid,
  family_id uuid,
  member_id uuid,
  member_role text
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT s.id, s.user_id, fm.family_id, fm.id, fm.role::text
  FROM public.sessions s
  JOIN public.users u ON u.id = s.user_id
  JOIN public.family_members fm ON fm.user_id = u.id AND fm.deleted_at IS NULL
  JOIN public.families f ON f.id = fm.family_id AND f.deleted_at IS NULL
  WHERE s.token_hash = p_token_hash
    AND s.revoked_at IS NULL
    AND s.expires_at > now()
    AND u.deleted_at IS NULL
  ORDER BY fm.created_at ASC
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION public.app_user_in_family(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_parent_in_family(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_member_in_family(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.resolve_planned_session(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.app_user_id() TO planned_app;
GRANT EXECUTE ON FUNCTION public.app_family_id() TO planned_app;
GRANT EXECUTE ON FUNCTION public.app_member_id() TO planned_app;
GRANT EXECUTE ON FUNCTION public.app_member_role() TO planned_app;
GRANT EXECUTE ON FUNCTION public.app_auth_flow() TO planned_app;
GRANT EXECUTE ON FUNCTION public.app_signup_family_id() TO planned_app;
GRANT EXECUTE ON FUNCTION public.app_user_in_family(uuid, uuid) TO planned_app;
GRANT EXECUTE ON FUNCTION public.app_parent_in_family(uuid, uuid) TO planned_app;
GRANT EXECUTE ON FUNCTION public.app_member_in_family(uuid, uuid) TO planned_app;
GRANT EXECUTE ON FUNCTION public.resolve_planned_session(text) TO planned_app;

-- Core identity and tenant tables.
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS users_tenant_policy ON public.users;
CREATE POLICY users_tenant_policy ON public.users
FOR ALL TO planned_app
USING (
  id = public.app_user_id()
  OR public.app_user_in_family(id, public.app_family_id())
  OR public.app_auth_flow() IN ('login', 'signup', 'forgot')
)
WITH CHECK (
  id = public.app_user_id()
  OR public.app_auth_flow() = 'signup'
  OR public.app_parent_in_family(public.app_user_id(), public.app_family_id())
);

ALTER TABLE public.families ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.families FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS families_tenant_policy ON public.families;
CREATE POLICY families_tenant_policy ON public.families
FOR ALL TO planned_app
USING (id = public.app_family_id())
WITH CHECK (id = public.app_family_id() OR public.app_auth_flow() = 'signup');

ALTER TABLE public.family_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.family_members FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS family_members_tenant_policy ON public.family_members;
CREATE POLICY family_members_tenant_policy ON public.family_members
FOR ALL TO planned_app
USING (
  family_id = public.app_family_id()
  OR (public.app_auth_flow() = 'login' AND user_id = public.app_user_id())
)
WITH CHECK (
  family_id = public.app_family_id()
  OR (public.app_auth_flow() = 'signup'
      AND family_id = public.app_signup_family_id()
      AND user_id = public.app_user_id())
);

-- Family-owned business and ledger data.
ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS accounts_tenant_policy ON public.accounts;
CREATE POLICY accounts_tenant_policy ON public.accounts
FOR ALL TO planned_app
USING (family_id = public.app_family_id())
WITH CHECK (family_id = public.app_family_id());

ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transactions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS transactions_tenant_policy ON public.transactions;
CREATE POLICY transactions_tenant_policy ON public.transactions
FOR ALL TO planned_app
USING (family_id = public.app_family_id())
WITH CHECK (family_id = public.app_family_id());

ALTER TABLE public.goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.goals FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS goals_tenant_policy ON public.goals;
CREATE POLICY goals_tenant_policy ON public.goals
FOR ALL TO planned_app
USING (family_id = public.app_family_id())
WITH CHECK (family_id = public.app_family_id());

ALTER TABLE public.allowance_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.allowance_rules FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS allowance_rules_tenant_policy ON public.allowance_rules;
CREATE POLICY allowance_rules_tenant_policy ON public.allowance_rules
FOR ALL TO planned_app
USING (family_id = public.app_family_id())
WITH CHECK (family_id = public.app_family_id());

ALTER TABLE public.approval_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_requests FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS approval_requests_tenant_policy ON public.approval_requests;
CREATE POLICY approval_requests_tenant_policy ON public.approval_requests
FOR ALL TO planned_app
USING (family_id = public.app_family_id())
WITH CHECK (family_id = public.app_family_id());

ALTER TABLE public.family_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.family_rules FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS family_rules_tenant_policy ON public.family_rules;
CREATE POLICY family_rules_tenant_policy ON public.family_rules
FOR ALL TO planned_app
USING (family_id = public.app_family_id())
WITH CHECK (family_id = public.app_family_id());

ALTER TABLE public.family_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.family_settings FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS family_settings_tenant_policy ON public.family_settings;
CREATE POLICY family_settings_tenant_policy ON public.family_settings
FOR ALL TO planned_app
USING (family_id = public.app_family_id())
WITH CHECK (family_id = public.app_family_id());

-- Child/member records are visible only inside the active household.
ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_entries FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS journal_entries_tenant_policy ON public.journal_entries;
CREATE POLICY journal_entries_tenant_policy ON public.journal_entries
FOR ALL TO planned_app
USING (public.app_member_in_family(member_id, public.app_family_id()))
WITH CHECK (public.app_member_in_family(member_id, public.app_family_id()));

ALTER TABLE public.lesson_completions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_completions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lesson_completions_tenant_policy ON public.lesson_completions;
CREATE POLICY lesson_completions_tenant_policy ON public.lesson_completions
FOR ALL TO planned_app
USING (public.app_member_in_family(member_id, public.app_family_id()))
WITH CHECK (public.app_member_in_family(member_id, public.app_family_id()));

ALTER TABLE public.member_achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_achievements FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS member_achievements_tenant_policy ON public.member_achievements;
CREATE POLICY member_achievements_tenant_policy ON public.member_achievements
FOR ALL TO planned_app
USING (public.app_member_in_family(member_id, public.app_family_id()))
WITH CHECK (public.app_member_in_family(member_id, public.app_family_id()));

-- Session and recovery rows are isolated by user identity. Parent account
-- deletion/password administration may revoke sessions for members in its family.
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sessions_tenant_policy ON public.sessions;
CREATE POLICY sessions_tenant_policy ON public.sessions
FOR ALL TO planned_app
USING (
  user_id = public.app_user_id()
  OR (public.app_member_role() = 'parent' AND public.app_user_in_family(user_id, public.app_family_id()))
)
WITH CHECK (
  user_id = public.app_user_id()
  OR (public.app_member_role() = 'parent' AND public.app_user_in_family(user_id, public.app_family_id()))
);

ALTER TABLE public.password_reset_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.password_reset_tokens FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS password_reset_tokens_tenant_policy ON public.password_reset_tokens;
CREATE POLICY password_reset_tokens_tenant_policy ON public.password_reset_tokens
FOR ALL TO planned_app
USING (user_id = public.app_user_id())
WITH CHECK (user_id = public.app_user_id());

ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_log FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS audit_log_tenant_policy ON public.audit_log;
CREATE POLICY audit_log_tenant_policy ON public.audit_log
FOR ALL TO planned_app
USING (family_id = public.app_family_id())
WITH CHECK (
  family_id = public.app_family_id()
  OR (family_id IS NULL AND public.app_auth_flow() IN ('login', 'signup', 'forgot', 'reset'))
);

-- Global abuse throttling table: HMAC keys are not household records.
ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.api_rate_limits FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS api_rate_limits_service_policy ON public.api_rate_limits;
CREATE POLICY api_rate_limits_service_policy ON public.api_rate_limits
FOR ALL TO planned_app
USING (true)
WITH CHECK (true);


-- Narrow public authentication lookups so the runtime role does not need broad
-- SELECT access to users or password-reset token tables.
CREATE OR REPLACE FUNCTION public.planned_email_exists(p_email text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users u
    WHERE lower(u.email) = lower(p_email)
      AND u.deleted_at IS NULL
  )
$$;

CREATE OR REPLACE FUNCTION public.resolve_planned_login_user(p_identifier text)
RETURNS TABLE (
  user_id uuid,
  password_hash text,
  failed_login_count integer,
  display_name text
)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT u.id, u.password_hash, u.failed_login_count, u.display_name
  FROM public.users u
  WHERE (lower(u.email) = lower(p_identifier) OR lower(u.username) = lower(p_identifier))
    AND u.deleted_at IS NULL
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.resolve_planned_forgot_user(p_email text)
RETURNS TABLE (user_id uuid, email text, display_name text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT u.id, u.email, u.display_name
  FROM public.users u
  WHERE lower(u.email) = lower(p_email)
    AND u.deleted_at IS NULL
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.resolve_planned_reset_token(p_token_hash text)
RETURNS TABLE (token_id uuid, user_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT t.id, t.user_id
  FROM public.password_reset_tokens t
  WHERE t.token_hash = p_token_hash
    AND t.used_at IS NULL
    AND t.expires_at > now()
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION public.planned_email_exists(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.resolve_planned_login_user(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.resolve_planned_forgot_user(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.resolve_planned_reset_token(text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.planned_email_exists(text) TO planned_app;
GRANT EXECUTE ON FUNCTION public.resolve_planned_login_user(text) TO planned_app;
GRANT EXECUTE ON FUNCTION public.resolve_planned_forgot_user(text) TO planned_app;
GRANT EXECUTE ON FUNCTION public.resolve_planned_reset_token(text) TO planned_app;

DROP POLICY IF EXISTS users_tenant_policy ON public.users;
CREATE POLICY users_tenant_policy ON public.users
FOR ALL TO planned_app
USING (
  id = public.app_user_id()
  OR public.app_user_in_family(id, public.app_family_id())
)
WITH CHECK (
  id = public.app_user_id()
  OR public.app_auth_flow() = 'signup'
  OR public.app_parent_in_family(public.app_user_id(), public.app_family_id())
);

DROP POLICY IF EXISTS password_reset_tokens_tenant_policy ON public.password_reset_tokens;
CREATE POLICY password_reset_tokens_tenant_policy ON public.password_reset_tokens
FOR ALL TO planned_app
USING (user_id = public.app_user_id())
WITH CHECK (user_id = public.app_user_id());


-- A narrow global username existence lookup avoids granting cross-tenant user reads.
CREATE OR REPLACE FUNCTION public.planned_username_exists(p_username text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    WHERE lower(u.username) = lower(p_username)
      AND u.deleted_at IS NULL
  )
$$;
REVOKE ALL ON FUNCTION public.planned_username_exists(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.planned_username_exists(text) TO planned_app;

-- Replace broad identity policies with command-specific least-privilege policies.
DROP POLICY IF EXISTS users_tenant_policy ON public.users;
DROP POLICY IF EXISTS users_select_policy ON public.users;
DROP POLICY IF EXISTS users_insert_policy ON public.users;
DROP POLICY IF EXISTS users_update_policy ON public.users;
DROP POLICY IF EXISTS users_delete_policy ON public.users;

CREATE POLICY users_select_policy ON public.users
FOR SELECT TO planned_app
USING (
  id = public.app_user_id()
  OR public.app_user_in_family(id, public.app_family_id())
);

CREATE POLICY users_insert_policy ON public.users
FOR INSERT TO planned_app
WITH CHECK (id = public.app_user_id());

CREATE POLICY users_update_policy ON public.users
FOR UPDATE TO planned_app
USING (
  id = public.app_user_id()
  OR (
    public.app_member_role() = 'parent'
    AND public.app_parent_in_family(public.app_user_id(), public.app_family_id())
    AND public.app_user_in_family(id, public.app_family_id())
  )
)
WITH CHECK (
  id = public.app_user_id()
  OR (
    public.app_member_role() = 'parent'
    AND public.app_parent_in_family(public.app_user_id(), public.app_family_id())
    AND public.app_user_in_family(id, public.app_family_id())
  )
);

CREATE POLICY users_delete_policy ON public.users
FOR DELETE TO planned_app
USING (
  id = public.app_user_id()
  OR (
    public.app_member_role() = 'parent'
    AND public.app_parent_in_family(public.app_user_id(), public.app_family_id())
    AND public.app_user_in_family(id, public.app_family_id())
  )
);

DROP POLICY IF EXISTS families_tenant_policy ON public.families;
DROP POLICY IF EXISTS families_select_policy ON public.families;
DROP POLICY IF EXISTS families_insert_policy ON public.families;
DROP POLICY IF EXISTS families_update_policy ON public.families;
DROP POLICY IF EXISTS families_delete_policy ON public.families;

CREATE POLICY families_select_policy ON public.families
FOR SELECT TO planned_app
USING (id = public.app_family_id());

CREATE POLICY families_insert_policy ON public.families
FOR INSERT TO planned_app
WITH CHECK (
  public.app_auth_flow() = 'signup'
  AND id = public.app_signup_family_id()
);

CREATE POLICY families_update_policy ON public.families
FOR UPDATE TO planned_app
USING (
  id = public.app_family_id()
  AND public.app_member_role() = 'parent'
  AND public.app_parent_in_family(public.app_user_id(), public.app_family_id())
)
WITH CHECK (
  id = public.app_family_id()
  AND public.app_member_role() = 'parent'
  AND public.app_parent_in_family(public.app_user_id(), public.app_family_id())
);

CREATE POLICY families_delete_policy ON public.families
FOR DELETE TO planned_app
USING (
  id = public.app_family_id()
  AND public.app_member_role() = 'parent'
  AND public.app_parent_in_family(public.app_user_id(), public.app_family_id())
);

DROP POLICY IF EXISTS family_members_tenant_policy ON public.family_members;
DROP POLICY IF EXISTS family_members_select_policy ON public.family_members;
DROP POLICY IF EXISTS family_members_insert_policy ON public.family_members;
DROP POLICY IF EXISTS family_members_update_policy ON public.family_members;
DROP POLICY IF EXISTS family_members_delete_policy ON public.family_members;

CREATE POLICY family_members_select_policy ON public.family_members
FOR SELECT TO planned_app
USING (
  family_id = public.app_family_id()
  OR (public.app_auth_flow() = 'login' AND user_id = public.app_user_id())
);

CREATE POLICY family_members_insert_policy ON public.family_members
FOR INSERT TO planned_app
WITH CHECK (
  (family_id = public.app_family_id()
    AND public.app_member_role() = 'parent'
    AND public.app_parent_in_family(public.app_user_id(), family_id))
  OR (public.app_auth_flow() = 'signup'
      AND family_id = public.app_signup_family_id()
      AND user_id = public.app_user_id())
);

CREATE POLICY family_members_update_policy ON public.family_members
FOR UPDATE TO planned_app
USING (
  family_id = public.app_family_id()
  AND public.app_member_role() = 'parent'
  AND public.app_parent_in_family(public.app_user_id(), public.app_family_id())
)
WITH CHECK (
  family_id = public.app_family_id()
  AND public.app_member_role() = 'parent'
  AND public.app_parent_in_family(public.app_user_id(), public.app_family_id())
);

CREATE POLICY family_members_delete_policy ON public.family_members
FOR DELETE TO planned_app
USING (
  family_id = public.app_family_id()
  AND public.app_member_role() = 'parent'
  AND public.app_parent_in_family(public.app_user_id(), public.app_family_id())
);


-- Parent-only boolean lookup for hard deletion. Other-family membership IDs are never exposed.
CREATE OR REPLACE FUNCTION public.app_user_has_other_active_family(p_user_id uuid, p_current_family_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT
    public.app_parent_in_family(public.app_user_id(), p_current_family_id)
    AND public.app_user_in_family(p_user_id, p_current_family_id)
    AND EXISTS (
      SELECT 1
      FROM public.family_members fm
      JOIN public.families f ON f.id = fm.family_id
      WHERE fm.user_id = p_user_id
        AND fm.family_id <> p_current_family_id
        AND fm.deleted_at IS NULL
        AND f.deleted_at IS NULL
    )
$$;

REVOKE ALL ON FUNCTION public.app_user_has_other_active_family(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_user_has_other_active_family(uuid, uuid) TO planned_app;
