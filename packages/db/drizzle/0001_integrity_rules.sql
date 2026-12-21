-- Integrity rules that must hold no matter which client writes.

-- 1. Pregame archive is immutable: the first freeze for a day wins.
CREATE OR REPLACE FUNCTION mainer_reject_archive_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'pregame archive is immutable: % on % is not allowed', TG_OP, TG_TABLE_NAME
		USING ERRCODE = 'integrity_constraint_violation';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER pregame_archive_immutable
	BEFORE UPDATE OR DELETE ON pregame_archive
	FOR EACH ROW EXECUTE FUNCTION mainer_reject_archive_mutation();
--> statement-breakpoint
CREATE TRIGGER pregame_candidates_immutable
	BEFORE UPDATE OR DELETE ON pregame_candidates
	FOR EACH ROW EXECUTE FUNCTION mainer_reject_archive_mutation();
--> statement-breakpoint
CREATE TRIGGER pregame_archive_no_truncate
	BEFORE TRUNCATE ON pregame_archive
	FOR EACH STATEMENT EXECUTE FUNCTION mainer_reject_archive_mutation();
--> statement-breakpoint
CREATE TRIGGER pregame_candidates_no_truncate
	BEFORE TRUNCATE ON pregame_candidates
	FOR EACH STATEMENT EXECUTE FUNCTION mainer_reject_archive_mutation();
--> statement-breakpoint
-- Candidates may only be added in the same transaction that created their archive day.
CREATE OR REPLACE FUNCTION mainer_candidates_same_transaction() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pregame_archive a
		WHERE a.slate_day = NEW.slate_day AND a.xmin::text = (pg_current_xact_id()::text::bigint % 4294967296)::text
	) THEN
		RAISE EXCEPTION 'pregame candidates for % can only be inserted with their archive', NEW.slate_day
			USING ERRCODE = 'integrity_constraint_violation';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER pregame_candidates_with_archive
	BEFORE INSERT ON pregame_candidates
	FOR EACH ROW EXECUTE FUNCTION mainer_candidates_same_transaction();
--> statement-breakpoint
-- 2. Non-degrading same-day research: the served document for (day, kind) may only be
--    replaced by one whose coverage keys contain every previously served key.
CREATE OR REPLACE FUNCTION mainer_research_nondegrading() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
	lost integer;
BEGIN
	IF NOT (NEW.coverage_keys @> OLD.coverage_keys) THEN
		SELECT count(*) INTO lost FROM unnest(OLD.coverage_keys) k WHERE NOT (k = ANY (NEW.coverage_keys));
		RAISE EXCEPTION 'Keeping stored research for % (%): candidate lost % same-day evidence field(s)',
			OLD.slate_day, OLD.kind, lost
			USING ERRCODE = 'check_violation';
	END IF;
	NEW.updated_at := now();
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER research_current_nondegrading
	BEFORE UPDATE ON research_current
	FOR EACH ROW EXECUTE FUNCTION mainer_research_nondegrading();
--> statement-breakpoint
ALTER TABLE research_current ADD CONSTRAINT research_current_kind_check CHECK (kind IN ('hobby', 'pregame'));
--> statement-breakpoint
-- 3. Team reference data (canonical NHL codes and daily.hockey slugs).
INSERT INTO teams (code, daily_hockey_slug) VALUES
	('ANA', 'anaheim-ducks'), ('BOS', 'boston-bruins'), ('BUF', 'buffalo-sabres'), ('CAR', 'carolina-hurricanes'),
	('CBJ', 'columbus-blue-jackets'), ('CGY', 'calgary-flames'), ('CHI', 'chicago-blackhawks'), ('COL', 'colorado-avalanche'),
	('DAL', 'dallas-stars'), ('DET', 'detroit-red-wings'), ('EDM', 'edmonton-oilers'), ('FLA', 'florida-panthers'),
	('LAK', 'los-angeles-kings'), ('MIN', 'minnesota-wild'), ('MTL', 'montreal-canadiens'), ('NJD', 'new-jersey-devils'),
	('NSH', 'nashville-predators'), ('NYI', 'new-york-islanders'), ('NYR', 'new-york-rangers'), ('OTT', 'ottawa-senators'),
	('PHI', 'philadelphia-flyers'), ('PIT', 'pittsburgh-penguins'), ('SEA', 'seattle-kraken'), ('SJS', 'san-jose-sharks'),
	('STL', 'st-louis-blues'), ('TBL', 'tampa-bay-lightning'), ('TOR', 'toronto-maple-leafs'), ('UTA', 'utah-mammoth'),
	('VAN', 'vancouver-canucks'), ('VGK', 'vegas-golden-knights'), ('WPG', 'winnipeg-jets'), ('WSH', 'washington-capitals')
ON CONFLICT (code) DO NOTHING;
--> statement-breakpoint
-- 4. Defense in depth for Supabase: RLS on every public table (no policies), and no
--    PostgREST role grants at all.
DO $$
DECLARE t record;
BEGIN
	FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
		EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.tablename);
	END LOOP;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
		EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon';
		EXECUTE 'REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon';
	END IF;
	IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
		EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated';
		EXECUTE 'REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM authenticated';
	END IF;
END;
$$;
