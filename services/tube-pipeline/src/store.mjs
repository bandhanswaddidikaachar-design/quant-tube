/**
 * SQLite WAL store (node:sqlite) for QuantTube Control Plane.
 *
 * Enforces:
 *   - PRAGMA journal_mode = WAL, synchronous = FULL, foreign_keys = ON
 *   - Strictly integer money & watch-time columns (CHECK typeof(...) = 'integer')
 *   - Append-only immutability triggers on vod_state_transitions, live_stream_events,
 *     watch_time_ledger, payout_batches, payout_batch_items, and idempotency_keys.
 */

import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS channels (
  id                         TEXT PRIMARY KEY,
  handle                     TEXT NOT NULL UNIQUE,
  owner_quant_id             TEXT NOT NULL,
  display_name               TEXT NOT NULL,
  rev_share_bps              INTEGER NOT NULL DEFAULT 7000 CHECK (typeof(rev_share_bps) = 'integer' AND rev_share_bps >= 0 AND rev_share_bps <= 10000),
  daily_egress_budget_bytes  INTEGER NOT NULL DEFAULT 107374182400 CHECK (typeof(daily_egress_budget_bytes) = 'integer' AND daily_egress_budget_bytes > 0),
  status                     TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED')),
  created_at                 TEXT NOT NULL,
  updated_at                 TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_channels_owner
  ON channels (owner_quant_id, status);

CREATE TABLE IF NOT EXISTS vod_assets (
  id                  TEXT PRIMARY KEY,
  channel_id          TEXT NOT NULL REFERENCES channels(id),
  title               TEXT NOT NULL,
  description         TEXT NOT NULL DEFAULT '',
  visibility          TEXT NOT NULL DEFAULT 'PUBLIC' CHECK (visibility IN ('PUBLIC', 'UNLISTED', 'PRIVATE', 'MEMBERS_ONLY')),
  age_rating          TEXT NOT NULL DEFAULT 'ALL' CHECK (age_rating IN ('ALL', '13+', '18+')),
  state               TEXT NOT NULL CHECK (state IN ('UPLOADED', 'TRANSCODING', 'READY_PUBLISHED', 'MODERATION_HOLD')),
  storage_key         TEXT NOT NULL,
  duration_ms         INTEGER NOT NULL DEFAULT 0 CHECK (typeof(duration_ms) = 'integer' AND duration_ms >= 0),
  source_codec        TEXT NOT NULL DEFAULT 'h264',
  ffmpeg_profile_json TEXT NOT NULL DEFAULT '{}',
  renditions_json     TEXT NOT NULL DEFAULT '[]',
  hls_master_url      TEXT,
  dash_manifest_url   TEXT,
  poster_url          TEXT,
  moderation_reason   TEXT NOT NULL DEFAULT '',
  content_sha256      TEXT,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  published_at        TEXT
);

CREATE INDEX IF NOT EXISTS idx_vod_channel_state
  ON vod_assets (channel_id, state, created_at);

CREATE TABLE IF NOT EXISTS vod_state_transitions (
  seq        INTEGER PRIMARY KEY AUTOINCREMENT,
  id         TEXT NOT NULL UNIQUE,
  vod_id     TEXT NOT NULL REFERENCES vod_assets(id),
  from_state TEXT,
  to_state   TEXT NOT NULL CHECK (to_state IN ('UPLOADED', 'TRANSCODING', 'READY_PUBLISHED', 'MODERATION_HOLD')),
  reason     TEXT NOT NULL DEFAULT '',
  actor_id   TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_vod_transitions_vod
  ON vod_state_transitions (vod_id, seq);

CREATE TABLE IF NOT EXISTS live_streams (
  id                  TEXT PRIMARY KEY,
  channel_id          TEXT NOT NULL REFERENCES channels(id),
  title               TEXT NOT NULL,
  ingest_protocol     TEXT NOT NULL DEFAULT 'RTMP' CHECK (ingest_protocol IN ('RTMP', 'WHIP', 'SRT')),
  status              TEXT NOT NULL CHECK (status IN ('IDLE', 'LIVE', 'ENDED', 'TAKEDOWN')),
  stream_key_hash     TEXT NOT NULL,
  stream_key_prefix   TEXT NOT NULL,
  stream_key_version  INTEGER NOT NULL DEFAULT 1 CHECK (typeof(stream_key_version) = 'integer' AND stream_key_version >= 1),
  rtmp_ingest_url     TEXT NOT NULL,
  whip_ingest_url     TEXT NOT NULL,
  ll_hls_playback_url TEXT NOT NULL,
  started_at          TEXT,
  ended_at            TEXT,
  takedown_reason     TEXT NOT NULL DEFAULT '',
  takedown_actor_id   TEXT,
  takedown_at         TEXT,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_live_streams_channel_status
  ON live_streams (channel_id, status);

CREATE TABLE IF NOT EXISTS live_stream_events (
  seq           INTEGER PRIMARY KEY AUTOINCREMENT,
  id            TEXT NOT NULL UNIQUE,
  stream_id     TEXT NOT NULL REFERENCES live_streams(id),
  event_type    TEXT NOT NULL CHECK (event_type IN ('KEY_CREATED', 'KEY_ROTATED', 'INGEST_START', 'INGEST_STOP', 'EMERGENCY_TAKEDOWN')),
  actor_id      TEXT NOT NULL,
  reason        TEXT NOT NULL DEFAULT '',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at    TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_live_stream_events_stream
  ON live_stream_events (stream_id, seq);

CREATE TABLE IF NOT EXISTS watch_time_ledger (
  seq                   INTEGER PRIMARY KEY AUTOINCREMENT,
  id                    TEXT NOT NULL UNIQUE,
  channel_id            TEXT NOT NULL REFERENCES channels(id),
  vod_id                TEXT REFERENCES vod_assets(id),
  stream_id             TEXT REFERENCES live_streams(id),
  viewer_hash           TEXT NOT NULL,
  surface               TEXT NOT NULL CHECK (surface IN ('QuanTube', 'QuantChat', 'Quanty', 'QuantWave')),
  watch_seconds         INTEGER NOT NULL CHECK (typeof(watch_seconds) = 'integer' AND watch_seconds > 0),
  qualified_views       INTEGER NOT NULL DEFAULT 1 CHECK (typeof(qualified_views) = 'integer' AND qualified_views >= 0),
  gross_paise           INTEGER NOT NULL DEFAULT 0 CHECK (typeof(gross_paise) = 'integer' AND gross_paise >= 0),
  creator_earning_paise INTEGER NOT NULL DEFAULT 0 CHECK (typeof(creator_earning_paise) = 'integer' AND creator_earning_paise >= 0),
  platform_fee_paise    INTEGER NOT NULL DEFAULT 0 CHECK (typeof(platform_fee_paise) = 'integer' AND platform_fee_paise >= 0),
  occurred_at_ms        INTEGER NOT NULL CHECK (typeof(occurred_at_ms) = 'integer'),
  created_at            TEXT NOT NULL,
  CHECK (creator_earning_paise + platform_fee_paise = gross_paise),
  CHECK (vod_id IS NOT NULL OR stream_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_watch_time_channel
  ON watch_time_ledger (channel_id, created_at);

CREATE TABLE IF NOT EXISTS payout_batches (
  seq                        INTEGER PRIMARY KEY AUTOINCREMENT,
  id                         TEXT NOT NULL UNIQUE,
  idempotency_key            TEXT NOT NULL UNIQUE,
  request_hash               TEXT NOT NULL,
  period_start               TEXT NOT NULL,
  period_end                 TEXT NOT NULL,
  currency                   TEXT NOT NULL CHECK (currency = 'INR'),
  tds_bps                    INTEGER NOT NULL DEFAULT 1000 CHECK (typeof(tds_bps) = 'integer' AND tds_bps >= 0 AND tds_bps <= 3000),
  total_watch_seconds        INTEGER NOT NULL CHECK (typeof(total_watch_seconds) = 'integer' AND total_watch_seconds >= 0),
  total_gross_paise          INTEGER NOT NULL CHECK (typeof(total_gross_paise) = 'integer' AND total_gross_paise >= 0),
  total_creator_payout_paise INTEGER NOT NULL CHECK (typeof(total_creator_payout_paise) = 'integer' AND total_creator_payout_paise >= 0),
  total_tds_paise            INTEGER NOT NULL CHECK (typeof(total_tds_paise) = 'integer' AND total_tds_paise >= 0),
  total_net_paise            INTEGER NOT NULL CHECK (typeof(total_net_paise) = 'integer' AND total_net_paise >= 0),
  total_platform_fee_paise   INTEGER NOT NULL CHECK (typeof(total_platform_fee_paise) = 'integer' AND total_platform_fee_paise >= 0),
  item_count                 INTEGER NOT NULL CHECK (typeof(item_count) = 'integer' AND item_count >= 0),
  target_rail                TEXT NOT NULL CHECK (target_rail = 'QuantPay'),
  payload_sha256             TEXT NOT NULL,
  payload_json               TEXT NOT NULL,
  status                     TEXT NOT NULL CHECK (status IN ('READY_FOR_QUANTPAY')),
  created_at                 TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payout_batch_items (
  seq                   INTEGER PRIMARY KEY AUTOINCREMENT,
  id                    TEXT NOT NULL UNIQUE,
  batch_id              TEXT NOT NULL REFERENCES payout_batches(id),
  ledger_entry_id       TEXT NOT NULL UNIQUE REFERENCES watch_time_ledger(id),
  channel_id            TEXT NOT NULL REFERENCES channels(id),
  creator_id            TEXT NOT NULL,
  watch_seconds         INTEGER NOT NULL CHECK (typeof(watch_seconds) = 'integer' AND watch_seconds > 0),
  gross_paise           INTEGER NOT NULL CHECK (typeof(gross_paise) = 'integer' AND gross_paise > 0),
  creator_earning_paise INTEGER NOT NULL CHECK (typeof(creator_earning_paise) = 'integer' AND creator_earning_paise >= 0),
  tds_paise             INTEGER NOT NULL CHECK (typeof(tds_paise) = 'integer' AND tds_paise >= 0),
  net_payout_paise      INTEGER NOT NULL CHECK (typeof(net_payout_paise) = 'integer' AND net_payout_paise >= 0),
  created_at            TEXT NOT NULL,
  CHECK (tds_paise + net_payout_paise = creator_earning_paise)
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  seq             INTEGER PRIMARY KEY AUTOINCREMENT,
  idempotency_key TEXT NOT NULL,
  method          TEXT NOT NULL,
  path            TEXT NOT NULL,
  request_hash    TEXT NOT NULL,
  status_code     INTEGER NOT NULL,
  response_json   TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  UNIQUE (idempotency_key, method, path)
);

-- Append-only immutability triggers
CREATE TRIGGER IF NOT EXISTS tr_vod_transitions_no_update BEFORE UPDATE ON vod_state_transitions BEGIN SELECT RAISE(ABORT, 'vod_state_transitions is append-only'); END;
CREATE TRIGGER IF NOT EXISTS tr_vod_transitions_no_delete BEFORE DELETE ON vod_state_transitions BEGIN SELECT RAISE(ABORT, 'vod_state_transitions is append-only'); END;

CREATE TRIGGER IF NOT EXISTS tr_live_events_no_update BEFORE UPDATE ON live_stream_events BEGIN SELECT RAISE(ABORT, 'live_stream_events is append-only'); END;
CREATE TRIGGER IF NOT EXISTS tr_live_events_no_delete BEFORE DELETE ON live_stream_events BEGIN SELECT RAISE(ABORT, 'live_stream_events is append-only'); END;

CREATE TRIGGER IF NOT EXISTS tr_watch_time_no_update BEFORE UPDATE ON watch_time_ledger BEGIN SELECT RAISE(ABORT, 'watch_time_ledger is append-only'); END;
CREATE TRIGGER IF NOT EXISTS tr_watch_time_no_delete BEFORE DELETE ON watch_time_ledger BEGIN SELECT RAISE(ABORT, 'watch_time_ledger is append-only'); END;

CREATE TRIGGER IF NOT EXISTS tr_payout_batches_no_update BEFORE UPDATE ON payout_batches BEGIN SELECT RAISE(ABORT, 'payout_batches is append-only'); END;
CREATE TRIGGER IF NOT EXISTS tr_payout_batches_no_delete BEFORE DELETE ON payout_batches BEGIN SELECT RAISE(ABORT, 'payout_batches is append-only'); END;

CREATE TRIGGER IF NOT EXISTS tr_payout_batch_items_no_update BEFORE UPDATE ON payout_batch_items BEGIN SELECT RAISE(ABORT, 'payout_batch_items is append-only'); END;
CREATE TRIGGER IF NOT EXISTS tr_payout_batch_items_no_delete BEFORE DELETE ON payout_batch_items BEGIN SELECT RAISE(ABORT, 'payout_batch_items is append-only'); END;

CREATE TRIGGER IF NOT EXISTS tr_idempotency_keys_no_update BEFORE UPDATE ON idempotency_keys BEGIN SELECT RAISE(ABORT, 'idempotency_keys is append-only'); END;
CREATE TRIGGER IF NOT EXISTS tr_idempotency_keys_no_delete BEFORE DELETE ON idempotency_keys BEGIN SELECT RAISE(ABORT, 'idempotency_keys is append-only'); END;
`;

export function openStore(dbPath) {
  if (dbPath !== ":memory:") {
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  try {
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("PRAGMA synchronous = FULL;");
    db.exec("PRAGMA busy_timeout = 5000;");
    db.exec("PRAGMA foreign_keys = ON;");
    db.exec(SCHEMA);
  } catch (err) {
    try {
      db.close();
    } catch {
      // ignore
    }
    throw err;
  }
  return db;
}

export function withTransaction(db, fn) {
  db.exec("BEGIN IMMEDIATE;");
  try {
    const result = fn();
    db.exec("COMMIT;");
    return result;
  } catch (err) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // ignore
    }
    throw err;
  }
}

export function nowIso() {
  return new Date().toISOString();
}
