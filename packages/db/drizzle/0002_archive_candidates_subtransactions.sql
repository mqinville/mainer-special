-- Candidates may only be added by the transaction that created their archive day.
-- The archive row's xmin is a sub-transaction id when inserted inside a savepoint,
-- so compare the transaction start time instead (now() is fixed per transaction,
-- including sub-transactions; inserted_at defaults to now()).
CREATE OR REPLACE FUNCTION mainer_candidates_same_transaction() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
	IF NOT EXISTS (
		SELECT 1 FROM pregame_archive a
		WHERE a.slate_day = NEW.slate_day
			AND (a.inserted_at = now() OR a.xmin::text = (pg_current_xact_id()::text::bigint % 4294967296)::text)
	) THEN
		RAISE EXCEPTION 'pregame candidates for % can only be inserted with their archive', NEW.slate_day
			USING ERRCODE = 'integrity_constraint_violation';
	END IF;
	RETURN NEW;
END;
$$;
