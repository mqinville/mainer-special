CREATE TYPE "public"."fetch_status" AS ENUM('ok', 'http_error', 'network_error', 'invalid');--> statement-breakpoint
CREATE TYPE "public"."research_mode" AS ENUM('pregame', 'full_slate');--> statement-breakpoint
CREATE TYPE "public"."run_kind" AS ENUM('snapshot', 'slate', 'backtest', 'import');--> statement-breakpoint
CREATE TYPE "public"."run_status" AS ENUM('running', 'succeeded', 'partial', 'failed');--> statement-breakpoint
CREATE TYPE "public"."settlement_status" AS ENUM('hit', 'miss', 'unverified', 'pending');--> statement-breakpoint
CREATE TYPE "public"."source_kind" AS ENUM('github_contents', 'fanduel_skaters_csv', 'fanduel_goalies_csv', 'moneypuck_team_csv', 'moneypuck_skater_csv', 'nhl_score', 'nhl_club_schedule', 'nhl_boxscore', 'nhl_roster', 'nhl_logo', 'daily_hockey_game', 'daily_hockey_team_lines', 'legacy_import');--> statement-breakpoint
CREATE TABLE "audit_reports" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"snapshot_id" bigint NOT NULL,
	"passed" boolean NOT NULL,
	"failure" text,
	"payload" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "audit_reports_snapshot_id_unique" UNIQUE("snapshot_id")
);
--> statement-breakpoint
ALTER TABLE "audit_reports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "backtest_reports" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"run_id" uuid,
	"through_date" date NOT NULL,
	"generated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"schema_version" text NOT NULL,
	"payload" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "backtest_reports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "coaching_reviews" (
	"team" char(3) NOT NULL,
	"reviewed_on" date NOT NULL,
	"name" text NOT NULL,
	"style" text NOT NULL,
	"commentary" text NOT NULL,
	"implication" text NOT NULL,
	"source_title" text NOT NULL,
	"url" text NOT NULL,
	"source_published_on" text,
	"record" jsonb NOT NULL,
	"source_policy" text,
	"imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coaching_reviews_team_reviewed_on_pk" PRIMARY KEY("team","reviewed_on")
);
--> statement-breakpoint
ALTER TABLE "coaching_reviews" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "collector_snapshots" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"run_id" uuid,
	"as_of" date NOT NULL,
	"season" text NOT NULL,
	"generated_at" timestamp with time zone NOT NULL,
	"schema_version" text NOT NULL,
	"money_teams_ok" smallint NOT NULL,
	"player_count" integer NOT NULL,
	"publishable" boolean NOT NULL,
	"payload" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "collector_snapshots" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "games" (
	"id" bigint PRIMARY KEY NOT NULL,
	"slate_day" date NOT NULL,
	"start_utc" timestamp with time zone NOT NULL,
	"away_team" char(3) NOT NULL,
	"home_team" char(3) NOT NULL,
	"state" text NOT NULL,
	"venue" text,
	"last_seen_at" timestamp with time zone NOT NULL,
	"source_fetch_id" bigint
);
--> statement-breakpoint
ALTER TABLE "games" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "goalie_game_logs" (
	"source_player_id" text NOT NULL,
	"game_date" date NOT NULL,
	"team" text NOT NULL,
	"opponent" text,
	"season" text,
	"player" text,
	"row" jsonb NOT NULL,
	"source_fetch_id" bigint,
	"release_date" date,
	CONSTRAINT "goalie_game_logs_source_player_id_game_date_team_pk" PRIMARY KEY("source_player_id","game_date","team")
);
--> statement-breakpoint
ALTER TABLE "goalie_game_logs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "hobby_briefings" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"run_id" uuid,
	"slate_day" date NOT NULL,
	"generated_at" timestamp with time zone NOT NULL,
	"schema_version" text NOT NULL,
	"quality" jsonb NOT NULL,
	"coverage_keys" text[] NOT NULL,
	"payload" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hobby_briefings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ingest_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "run_kind" NOT NULL,
	"status" "run_status" DEFAULT 'running' NOT NULL,
	"slate_day" date,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"offline" boolean DEFAULT false NOT NULL,
	"args" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"summary" jsonb,
	"error" text
);
--> statement-breakpoint
ALTER TABLE "ingest_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "lineup_observations" (
	"slate_day" date NOT NULL,
	"team" char(3) NOT NULL,
	"unit" text NOT NULL,
	"players" text[] NOT NULL,
	"observed_date" date NOT NULL,
	"scope" text NOT NULL,
	"source_url" text NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	CONSTRAINT "lineup_observations_slate_day_team_unit_pk" PRIMARY KEY("slate_day","team","unit")
);
--> statement-breakpoint
ALTER TABLE "lineup_observations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "matchup_research" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"run_id" uuid,
	"slate_day" date NOT NULL,
	"mode" "research_mode" NOT NULL,
	"generated_at" timestamp with time zone NOT NULL,
	"schema_version" text NOT NULL,
	"snapshot_as_of" date NOT NULL,
	"game_count" smallint NOT NULL,
	"ready_games" smallint NOT NULL,
	"coverage_keys" text[] NOT NULL,
	"payload" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "matchup_research" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "player_boxscore_usage" (
	"game_id" bigint NOT NULL,
	"nhl_player_id" bigint NOT NULL,
	"team" text NOT NULL,
	"name" text NOT NULL,
	"position" char(1) NOT NULL,
	"sweater_number" smallint,
	"toi_minutes" double precision,
	"shifts" smallint,
	"shots" smallint,
	"blocks" smallint,
	"goals" smallint,
	"source_fetch_id" bigint,
	CONSTRAINT "player_boxscore_usage_game_id_nhl_player_id_pk" PRIMARY KEY("game_id","nhl_player_id")
);
--> statement-breakpoint
ALTER TABLE "player_boxscore_usage" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "player_situational_toi" (
	"game_id" text NOT NULL,
	"nhl_player_id" text NOT NULL,
	"team" text NOT NULL,
	"situation" text NOT NULL,
	"seconds" double precision NOT NULL,
	"source_fetch_id" bigint,
	CONSTRAINT "player_situational_toi_game_id_nhl_player_id_situation_pk" PRIMARY KEY("game_id","nhl_player_id","situation")
);
--> statement-breakpoint
ALTER TABLE "player_situational_toi" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pregame_archive" (
	"slate_day" date PRIMARY KEY NOT NULL,
	"schema_version" text NOT NULL,
	"captured_at" timestamp with time zone NOT NULL,
	"data_snapshot_as_of" date NOT NULL,
	"method" text NOT NULL,
	"rules" text NOT NULL,
	"payload" jsonb NOT NULL,
	"inserted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pregame_archive" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pregame_candidates" (
	"slate_day" date NOT NULL,
	"ordinal" smallint NOT NULL,
	"game_id" text NOT NULL,
	"start_utc" timestamp with time zone NOT NULL,
	"team" text NOT NULL,
	"away_team" text NOT NULL,
	"home_team" text NOT NULL,
	"player" text NOT NULL,
	"source_player_id" text NOT NULL,
	"market" text NOT NULL,
	"l10_hits" smallint NOT NULL,
	"l10_games" smallint NOT NULL,
	"l5_hits" smallint,
	"l5_games" smallint,
	"evidence_tier" text,
	"momentum" text,
	"opponent_percentile" double precision,
	CONSTRAINT "pregame_candidates_slate_day_ordinal_pk" PRIMARY KEY("slate_day","ordinal")
);
--> statement-breakpoint
ALTER TABLE "pregame_candidates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "research_current" (
	"slate_day" date NOT NULL,
	"kind" text NOT NULL,
	"document_id" bigint NOT NULL,
	"coverage_keys" text[] NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "research_current_slate_day_kind_pk" PRIMARY KEY("slate_day","kind")
);
--> statement-breakpoint
ALTER TABLE "research_current" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "rosters" (
	"slate_day" date NOT NULL,
	"team" char(3) NOT NULL,
	"retrieved_at" timestamp with time zone NOT NULL,
	"last_game_id" bigint,
	"last_game_date" date,
	"fetch_error" text,
	"last_game_fetch_error" text,
	"payload" jsonb NOT NULL,
	CONSTRAINT "rosters_slate_day_team_pk" PRIMARY KEY("slate_day","team")
);
--> statement-breakpoint
ALTER TABLE "rosters" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "settlements" (
	"slate_day" date NOT NULL,
	"ordinal" smallint NOT NULL,
	"status" "settlement_status" NOT NULL,
	"hit" boolean,
	"actual" smallint,
	"reason" text,
	"through_date" date NOT NULL,
	"settled_at" timestamp with time zone NOT NULL,
	"run_id" uuid,
	CONSTRAINT "settlements_slate_day_ordinal_pk" PRIMARY KEY("slate_day","ordinal")
);
--> statement-breakpoint
ALTER TABLE "settlements" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "skater_game_logs" (
	"source_player_id" text NOT NULL,
	"game_date" date NOT NULL,
	"team" char(3) NOT NULL,
	"opponent" text NOT NULL,
	"season" text NOT NULL,
	"player" text NOT NULL,
	"position" text NOT NULL,
	"goals" smallint NOT NULL,
	"assists" smallint NOT NULL,
	"points" smallint NOT NULL,
	"shots" smallint NOT NULL,
	"blocks" smallint NOT NULL,
	"source_fetch_id" bigint,
	"release_date" date,
	CONSTRAINT "skater_game_logs_source_player_id_game_date_team_pk" PRIMARY KEY("source_player_id","game_date","team")
);
--> statement-breakpoint
ALTER TABLE "skater_game_logs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "source_fetches" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"run_id" uuid,
	"url" text NOT NULL,
	"source_kind" "source_kind" NOT NULL,
	"retrieved_at" timestamp with time zone NOT NULL,
	"http_status" integer,
	"status" "fetch_status" NOT NULL,
	"sha256" text,
	"bytes" integer,
	"release_date" date,
	"latest_game_date" date,
	"error" text
);
--> statement-breakpoint
ALTER TABLE "source_fetches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "team_boxscore_games" (
	"game_id" bigint PRIMARY KEY NOT NULL,
	"game_date" date,
	"game_type" smallint,
	"state" text NOT NULL,
	"away_team" text NOT NULL,
	"home_team" text NOT NULL,
	"away_sog" smallint,
	"home_sog" smallint,
	"reconciled" boolean NOT NULL,
	"totals" jsonb,
	"source_fetch_id" bigint
);
--> statement-breakpoint
ALTER TABLE "team_boxscore_games" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "team_game_5v5" (
	"team" char(3) NOT NULL,
	"game_id" text NOT NULL,
	"game_date" date NOT NULL,
	"season" text,
	"ice_time_seconds" double precision NOT NULL,
	"x_goals_for" double precision,
	"x_goals_against" double precision,
	"shot_attempts_for" double precision,
	"shot_attempts_against" double precision,
	"unblocked_shot_attempts_for" double precision,
	"unblocked_shot_attempts_against" double precision,
	"high_danger_shots_for" double precision,
	"high_danger_shots_against" double precision,
	"source_fetch_id" bigint,
	CONSTRAINT "team_game_5v5_team_game_id_pk" PRIMARY KEY("team","game_id")
);
--> statement-breakpoint
ALTER TABLE "team_game_5v5" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "teams" (
	"code" char(3) PRIMARY KEY NOT NULL,
	"daily_hockey_slug" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "teams" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "verified_final_games" (
	"game_id" text PRIMARY KEY NOT NULL,
	"state" text NOT NULL,
	"verified_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "verified_final_games" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "audit_reports" ADD CONSTRAINT "audit_reports_snapshot_id_collector_snapshots_id_fk" FOREIGN KEY ("snapshot_id") REFERENCES "public"."collector_snapshots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "backtest_reports" ADD CONSTRAINT "backtest_reports_run_id_ingest_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."ingest_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collector_snapshots" ADD CONSTRAINT "collector_snapshots_run_id_ingest_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."ingest_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_away_team_teams_code_fk" FOREIGN KEY ("away_team") REFERENCES "public"."teams"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_home_team_teams_code_fk" FOREIGN KEY ("home_team") REFERENCES "public"."teams"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "games" ADD CONSTRAINT "games_source_fetch_id_source_fetches_id_fk" FOREIGN KEY ("source_fetch_id") REFERENCES "public"."source_fetches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goalie_game_logs" ADD CONSTRAINT "goalie_game_logs_source_fetch_id_source_fetches_id_fk" FOREIGN KEY ("source_fetch_id") REFERENCES "public"."source_fetches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hobby_briefings" ADD CONSTRAINT "hobby_briefings_run_id_ingest_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."ingest_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "matchup_research" ADD CONSTRAINT "matchup_research_run_id_ingest_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."ingest_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_boxscore_usage" ADD CONSTRAINT "player_boxscore_usage_source_fetch_id_source_fetches_id_fk" FOREIGN KEY ("source_fetch_id") REFERENCES "public"."source_fetches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_situational_toi" ADD CONSTRAINT "player_situational_toi_source_fetch_id_source_fetches_id_fk" FOREIGN KEY ("source_fetch_id") REFERENCES "public"."source_fetches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pregame_candidates" ADD CONSTRAINT "pregame_candidates_slate_day_pregame_archive_slate_day_fk" FOREIGN KEY ("slate_day") REFERENCES "public"."pregame_archive"("slate_day") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_run_id_ingest_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."ingest_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skater_game_logs" ADD CONSTRAINT "skater_game_logs_source_fetch_id_source_fetches_id_fk" FOREIGN KEY ("source_fetch_id") REFERENCES "public"."source_fetches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_fetches" ADD CONSTRAINT "source_fetches_run_id_ingest_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."ingest_runs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_boxscore_games" ADD CONSTRAINT "team_boxscore_games_source_fetch_id_source_fetches_id_fk" FOREIGN KEY ("source_fetch_id") REFERENCES "public"."source_fetches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_game_5v5" ADD CONSTRAINT "team_game_5v5_source_fetch_id_source_fetches_id_fk" FOREIGN KEY ("source_fetch_id") REFERENCES "public"."source_fetches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "backtest_reports_through_idx" ON "backtest_reports" USING btree ("through_date");--> statement-breakpoint
CREATE UNIQUE INDEX "collector_snapshots_asof_generated_uq" ON "collector_snapshots" USING btree ("as_of","generated_at");--> statement-breakpoint
CREATE INDEX "games_slate_day_idx" ON "games" USING btree ("slate_day");--> statement-breakpoint
CREATE UNIQUE INDEX "hobby_briefings_day_generated_uq" ON "hobby_briefings" USING btree ("slate_day","generated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "matchup_research_day_mode_generated_uq" ON "matchup_research" USING btree ("slate_day","mode","generated_at");--> statement-breakpoint
CREATE INDEX "player_boxscore_usage_team_idx" ON "player_boxscore_usage" USING btree ("team");--> statement-breakpoint
CREATE INDEX "skater_game_logs_team_idx" ON "skater_game_logs" USING btree ("team","game_date");--> statement-breakpoint
CREATE INDEX "source_fetches_run_idx" ON "source_fetches" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "source_fetches_url_idx" ON "source_fetches" USING btree ("url","retrieved_at");--> statement-breakpoint
CREATE INDEX "team_game_5v5_date_idx" ON "team_game_5v5" USING btree ("team","game_date");