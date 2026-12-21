-- 0001 revoked the PostgREST roles on the tables that existed then; Supabase's default
-- privileges grant them on every table created later.
DO $$
DECLARE r text;
BEGIN
	FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
		EXECUTE format('REVOKE ALL ON TABLE player_identity FROM %I', r);
	END LOOP;
END;
$$;
