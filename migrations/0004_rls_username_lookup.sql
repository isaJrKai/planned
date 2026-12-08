-- Narrow, security-definer existence lookup for globally unique child usernames.
-- Runtime does not need direct cross-tenant reads of the users table to check uniqueness.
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
