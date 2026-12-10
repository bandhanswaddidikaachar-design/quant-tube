-- QuanTube PostgreSQL Schema (db/001_tube_schema.sql)
-- Standalone isolated schema `quant_tube` (ADR-031, zero cross-schema FKs).
-- Strictly integer minor units (paise / watch_seconds via BIGINT) — zero floating-point money columns.
-- Mirrors the runtime SQLite WAL contract in services/tube-pipeline/src/store.mjs.

CREATE SCHEMA IF NOT EXISTS quant_tube;

CREATE TABLE IF NOT EXISTS quant_tube.channels (
  id                         TEXT PRIMARY KEY,
  handle                     TEXT NOT NULL UNIQUE,
  owner_quant_id             TEXT NOT NULL,
  display_name               TEXT NOT NULL,
  rev_share_bps              INTEGER NOT NULL DEFAULT 7000 CHECK (rev_share_bps >= 0 AND rev_share_bps <= 10000),
  daily_egress_budget_bytes  BIGINT NOT NULL DEFAULT 107374182400 CHECK (daily_egress_budget_bytes > 0),
  status                     TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED')),
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_quant_tube_channels_owner
  ON quant_tube.channels (owner_quant_id, status);

CREATE TABLE IF NOT EXISTS quant_tube.vod_assets (
  id                  TEXT PRIMARY KEY,
  channel_id          TEXT NOT NULL REFERENCES quant_tube.channels(id),
  title               TEXT NOT NULL,
  description         TEXT NOT NULL DEFAULT '',
  visibility          TEXT NOT NULL DEFAULT 'PUBLIC' CHECK (visibility IN ('PUBLIC', 'UNLISTED', 'PRIVATE', 'MEMBERS_ONLY')),
  age_rating          TEXT NOT NULL DEFAULT 'ALL' CHECK (age_rating IN ('ALL', '13+', '18+')),
  state               TEXT NOT NULL CHECK (state IN ('UPLOADED', 'TRANSCODING', 'READY_PUBLISHED', 'MODERATION_HOLD')),
  storage_key         TEXT NOT NULL,
  duration_ms         BIGINT NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
  source_codec        TEXT NOT NULL DEFAULT 'h264',
  ffmpeg_profile_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  renditions_json     JSONB NOT NULL DEFAULT '[]'::jsonb,
  hls_master_url      TEXT,
  dash_manifest_url   TEXT,
  poster_url          TEXT,
  moderation_reason   TEXT NOT NULL DEFAULT '',
  content_sha256      TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at        TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_quant_tube_vod_channel_state
  ON quant_tube.vod_assets (channel_id, state, created_at DESC);

CREATE TABLE IF NOT EXISTS quant_tube.vod_state_transitions (
  seq        BIGSERIAL PRIMARY KEY,
  id         TEXT NOT NULL UNIQUE,
  vod_id     TEXT NOT NULL REFERENCES quant_tube.vod_assets(id),
  from_state TEXT,
  to_state   TEXT NOT NULL CHECK (to_state IN ('UPLOADED', 'TRANSCODING', 'READY_PUBLISHED', 'MODERATION_HOLD')),
  reason     TEXT NOT NULL DEFAULT '',
  actor_id   TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_quant_tube_vod_transitions_vod
  ON quant_tube.vod_state_transitions (vod_id, seq);

CREATE TABLE IF NOT EXISTS quant_tube.live_streams (
  id                 TEXT PRIMARY KEY,
  channel_id         TEXT NOT NULL REFERENCES quant_tube.channels(id),
  title              TEXT NOT NULL,
  ingest_protocol    TEXT NOT NULL DEFAULT 'RTMP' CHECK (ingest_protocol IN ('RTMP', 'WHIP', 'SRT')),
  status             TEXT NOT NULL CHECK (status IN ('IDLE', 'LIVE', 'ENDED', 'TAKEDOWN')),
  stream_key_hash    TEXT NOT NULL,
  stream_key_prefix  TEXT NOT NULL,
  stream_key_version INTEGER NOT NULL DEFAULT 1 CHECK (stream_key_version >= 1),
  rtmp_ingest_url    TEXT NOT NULL,
  whip_ingest_url    TEXT NOT NULL,
  ll_hls_playback_url TEXT NOT NULL,
  started_at         TIMESTAMPTZ,
  ended_at           TIMESTAMPTZ,
  takedown_reason    TEXT NOT NULL DEFAULT '',
  takedown_actor_id  TEXT,
  takedown_at        TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_quant_tube_live_channel_status
  ON quant_tube.live_streams (channel_id, status);

CREATE TABLE IF NOT EXISTS quant_tube.live_stream_events (
  seq           BIGSERIAL PRIMARY KEY,
  id            TEXT NOT NULL UNIQUE,
  stream_id     TEXT NOT NULL REFERENCES quant_tube.live_streams(id),
  event_type    TEXT NOT NULL CHECK (event_type IN ('KEY_CREATED', 'KEY_ROTATED', 'INGEST_START', 'INGEST_STOP', 'EMERGENCY_TAKEDOWN')),
  actor_id      TEXT NOT NULL,
  reason        TEXT NOT NULL DEFAULT '',
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_quant_tube_live_events_stream
  ON quant_tube.live_stream_events (stream_id, seq);

CREATE TABLE IF NOT EXISTS quant_tube.watch_time_ledger (
  seq                   BIGSERIAL PRIMARY KEY,
  id                    TEXT NOT NULL UNIQUE,
  channel_id            TEXT NOT NULL REFERENCES quant_tube.channels(id),
  vod_id                TEXT REFERENCES quant_tube.vod_assets(id),
  stream_id             TEXT REFERENCES quant_tube.live_streams(id),
  viewer_hash           TEXT NOT NULL,
  surface               TEXT NOT NULL CHECK (surface IN ('QuanTube', 'QuantChat', 'Quanty', 'QuantWave')),
  watch_seconds         BIGINT NOT NULL CHECK (watch_seconds > 0),
  qualified_views       BIGINT NOT NULL DEFAULT 1 CHECK (qualified_views >= 0),
  gross_paise           BIGINT NOT NULL DEFAULT 0 CHECK (gross_paise >= 0),
  creator_earning_paise BIGINT NOT NULL DEFAULT 0 CHECK (creator_earning_paise >= 0),
  platform_fee_paise    BIGINT NOT NULL DEFAULT 0 CHECK (platform_fee_paise >= 0),
  occurred_at_ms        BIGINT NOT NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (creator_earning_paise + platform_fee_paise = gross_paise),
  CHECK (vod_id IS NOT NULL OR stream_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_quant_tube_watch_time_channel
  ON quant_tube.watch_time_ledger (channel_id, created_at);

CREATE TABLE IF NOT EXISTS quant_tube.payout_batches (
  seq                        BIGSERIAL PRIMARY KEY,
  id                         TEXT NOT NULL UNIQUE,
  idempotency_key            TEXT NOT NULL UNIQUE,
  request_hash               TEXT NOT NULL,
  period_start               TIMESTAMPTZ NOT NULL,
  period_end                 TIMESTAMPTZ NOT NULL,
  currency                   TEXT NOT NULL CHECK (currency = 'INR'),
  tds_bps                    INTEGER NOT NULL DEFAULT 1000 CHECK (tds_bps >= 0 AND tds_bps <= 3000),
  total_watch_seconds        BIGINT NOT NULL CHECK (total_watch_seconds >= 0),
  total_gross_paise          BIGINT NOT NULL CHECK (total_gross_paise >= 0),
  total_creator_payout_paise BIGINT NOT NULL CHECK (total_creator_payout_paise >= 0),
  total_tds_paise            BIGINT NOT NULL CHECK (total_tds_paise >= 0),
  total_net_paise            BIGINT NOT NULL CHECK (total_net_paise >= 0),
  total_platform_fee_paise   BIGINT NOT NULL CHECK (total_platform_fee_paise >= 0),
  item_count                 INTEGER NOT NULL CHECK (item_count >= 0),
  target_rail                TEXT NOT NULL CHECK (target_rail = 'QuantPay'),
  payload_sha256             TEXT NOT NULL,
  payload_json               JSONB NOT NULL,
  status                     TEXT NOT NULL CHECK (status IN ('READY_FOR_QUANTPAY')),
  created_at                 TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS quant_tube.payout_batch_items (
  seq                   BIGSERIAL PRIMARY KEY,
  id                    TEXT NOT NULL UNIQUE,
  batch_id              TEXT NOT NULL REFERENCES quant_tube.payout_batches(id),
  ledger_entry_id       TEXT NOT NULL UNIQUE REFERENCES quant_tube.watch_time_ledger(id),
  channel_id            TEXT NOT NULL REFERENCES quant_tube.channels(id),
  creator_id            TEXT NOT NULL,
  watch_seconds         BIGINT NOT NULL CHECK (watch_seconds > 0),
  gross_paise           BIGINT NOT NULL CHECK (gross_paise > 0),
  creator_earning_paise BIGINT NOT NULL CHECK (creator_earning_paise >= 0),
  tds_paise             BIGINT NOT NULL CHECK (tds_paise >= 0),
  net_payout_paise      BIGINT NOT NULL CHECK (net_payout_paise >= 0),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (tds_paise + net_payout_paise = creator_earning_paise)
);

CREATE TABLE IF NOT EXISTS quant_tube.idempotency_keys (
  seq             BIGSERIAL PRIMARY KEY,
  idempotency_key TEXT NOT NULL,
  method          TEXT NOT NULL,
  path            TEXT NOT NULL,
  request_hash    TEXT NOT NULL,
  status_code     INTEGER NOT NULL,
  response_json   JSONB NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (idempotency_key, method, path)
);

-- Fail-closed tenant/creator Row-Level Security scaffolding (ADR-025)
ALTER TABLE quant_tube.vod_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE quant_tube.watch_time_ledger ENABLE ROW LEVEL SECURITY;

CREATE POLICY quant_tube_vod_public_or_owner ON quant_tube.vod_assets
  USING (
    (state = 'READY_PUBLISHED' AND visibility IN ('PUBLIC', 'UNLISTED'))
    OR channel_id = current_setting('app.current_channel_id', true)
  );

CREATE POLICY quant_tube_watch_time_channel_isolation ON quant_tube.watch_time_ledger
  USING (channel_id = current_setting('app.current_channel_id', true));
