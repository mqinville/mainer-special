CREATE TABLE "player_identity" (
	"source_player_id" text PRIMARY KEY NOT NULL,
	"nhl_player_id" bigint NOT NULL,
	"matched_games" integer NOT NULL,
	CONSTRAINT "player_identity_nhl_player_id_unique" UNIQUE("nhl_player_id")
);
--> statement-breakpoint
ALTER TABLE "player_identity" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- Text ids become bigint in place: every row is kept, and a value that is not a number aborts the
-- whole migration (22P02). ALTER TYPE fires no row triggers, so the pregame_candidates
-- immutability triggers stay attached and enabled throughout.
ALTER TABLE "player_situational_toi" ALTER COLUMN "game_id" SET DATA TYPE bigint USING "game_id"::bigint;--> statement-breakpoint
ALTER TABLE "player_situational_toi" ALTER COLUMN "nhl_player_id" SET DATA TYPE bigint USING "nhl_player_id"::bigint;--> statement-breakpoint
ALTER TABLE "pregame_candidates" ALTER COLUMN "game_id" SET DATA TYPE bigint USING "game_id"::bigint;--> statement-breakpoint
ALTER TABLE "team_game_5v5" ALTER COLUMN "game_id" SET DATA TYPE bigint USING "game_id"::bigint;--> statement-breakpoint
ALTER TABLE "verified_final_games" ALTER COLUMN "game_id" SET DATA TYPE bigint USING "game_id"::bigint;