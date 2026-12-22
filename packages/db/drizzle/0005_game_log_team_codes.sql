-- The game-log provider writes MON and NJ; `canonical()` now translates both, so the stored logs
-- follow. `team` is part of each primary key: a row that already exists under the NHL code makes
-- the update fail (23505) and aborts the migration, so no row is ever merged or dropped.
-- `goalie_game_logs.row` is the provider's row, verbatim, and keeps its codes.
UPDATE "skater_game_logs" SET
	"team" = CASE "team" WHEN 'MON' THEN 'MTL' WHEN 'NJ' THEN 'NJD' ELSE "team" END,
	"opponent" = CASE "opponent" WHEN 'MON' THEN 'MTL' WHEN 'NJ' THEN 'NJD' ELSE "opponent" END
WHERE "team" IN ('MON', 'NJ') OR "opponent" IN ('MON', 'NJ');
--> statement-breakpoint
UPDATE "goalie_game_logs" SET
	"team" = CASE "team" WHEN 'MON' THEN 'MTL' WHEN 'NJ' THEN 'NJD' ELSE "team" END,
	"opponent" = CASE "opponent" WHEN 'MON' THEN 'MTL' WHEN 'NJ' THEN 'NJD' ELSE "opponent" END
WHERE "team" IN ('MON', 'NJ') OR "opponent" IN ('MON', 'NJ');
