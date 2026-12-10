# QuanTube (`quant-tube`)

Standalone Video & Live Streaming Control Plane for Quantrinity.

Built strictly outside `quant-platform` per **ADR-031**, licensed under **MIT**, and composed with 100% permissive / LGPL-dynamic-only media components (**MediaMTX** MIT, **SRS** MIT, **Owncast** MIT, **hls.js** Apache-2.0, **Shaka Player** Apache-2.0, and **LGPL-only FFmpeg** dynamically linked).

> **ZERO AGPL / ZERO GPL-FFMPEG / ZERO ARCHIVED LIVEPEER:** PeerTube (AGPL-3.0), `--enable-gpl` / `libx264` FFmpeg builds, and archived `go-livepeer` are strictly prohibited and blocked at runtime and in CI.

## Core Capabilities (`services/tube-pipeline`)

1. **Zero-Dependency Node 24 ESM + `node:sqlite` WAL + Isolated Postgres DDL (`db/001_tube_schema.sql`)**:
   - Uses Node.js 24 built-ins only (`node:http`, `node:sqlite`, `node:crypto`, `node:fs`, `node:path`, `node:url`) per **ADR-011**.
   - SQLite runs with `PRAGMA journal_mode = WAL`, `PRAGMA synchronous = FULL`, `PRAGMA foreign_keys = ON`, and `BEFORE UPDATE` / `BEFORE DELETE` immutability triggers on state transitions, stream audit events, watch-time ledger, payout batches, payout items, and idempotency keys.
   - Isolated PostgreSQL schema `quant_tube` with zero cross-schema foreign keys.

2. **VOD Upload & Adaptive HLS/DASH State Machine + LGPL-Only FFmpeg Guard**:
   - Enforces `UPLOADED -> TRANSCODING -> READY_PUBLISHED | MODERATION_HOLD` with immutable transition logs.
   - Every transcode job validates FFmpeg build/CLI flags through `ffmpeg-guard.mjs`: rejects `--enable-gpl`, `--enable-nonfree`, `libx264`, `libx265`, `libfdk_aac`, and static linking flags while allowing LGPL-safe codecs (`libopenh264`, `libvpx-vp9`, `libsvtav1`, `libaom-av1`, native `aac`, `libopus`) and CMAF/HLS/DASH faststart ladders.

3. **Live Stream Ingest Key Management & Instant Kill-Switch**:
   - Generates CSPRNG stream keys (`qt_live_...`), returns plaintext **once** on create/rotate, and persists only HMAC-SHA256 digests (`timingSafeEqual` verification).
   - Handles **MediaMTX** / **SRS** `RTMP` & `WHIP` ingest `publish` / `unpublish` hooks (`IDLE -> LIVE -> ENDED`).
   - Instant admin takedown (`TAKEDOWN`) revokes the stream key hash immediately, blocks reconnects (`403`), and emits an edge purge directive (`quant.tube.stream.takedown.v1`).

4. **Creator Studio Watch-Time Ledger, QuantPay Payout Hook & Safe Embeds**:
   - Tracks integer `watch_seconds`, `qualified_views`, and exact `BigInt` paise revenue splits (`creator_earning_paise + platform_fee_paise === gross_paise`).
   - Compiles unsettled watch-time earnings into idempotent **QuantPay** payout batch payloads (`quant.pay.payout.batch.v1`) protected by `Idempotency-Key` + `UNIQUE(ledger_entry_id)`.
   - Exposes safe, PII-stripped embed metadata for **QuantChat** and **Quanty** strictly gated on `READY_PUBLISHED` and non-`PRIVATE` visibility.

## Quickstart

```bash
# Run test suite (node --test)
npm test

# Start tube-pipeline server (default http://127.0.0.1:4330)
npm start
```

## Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `QUANT_TUBE_PORT` | `4330` | HTTP control-plane port |
| `QUANT_TUBE_BIND` | `127.0.0.1` | Bind address |
| `QUANT_TUBE_DB_PATH` | `./data/quant-tube-pipeline.sqlite` | SQLite WAL database path |
| `QUANT_TUBE_KEY_SECRET` | Ephemeral dev CSPRNG secret | HMAC-SHA256 key for stream key hashing |
| `QUANT_TUBE_PLAYBACK_BASE` | `https://cdn.tube.quantrinity.in` | Base origin for HLS/DASH/poster URLs |

## Permissive Sidecars (`infra/media-compose.yml`)

- `bluenviron/mediamtx:v1.11.3` (MIT) — RTMP / WHIP / WebRTC / SRT ingest + LL-HLS relay
- `ossrs/srs:v5.0.214` (MIT) — RTMP / WebRTC / HLS edge origin cluster
