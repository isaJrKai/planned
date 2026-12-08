-- Parent sessions expire sooner and all sessions expire after inactivity.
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
    AND s.last_seen_at > now() - CASE
      WHEN fm.role = 'parent'::public.member_role THEN interval '1 hour'
      ELSE interval '4 hours'
    END
    AND u.deleted_at IS NULL
  ORDER BY fm.created_at ASC
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION public.resolve_planned_session(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_planned_session(text) TO planned_app;
