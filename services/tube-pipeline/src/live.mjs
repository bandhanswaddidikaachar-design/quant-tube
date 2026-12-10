/**
 * Live Stream Ingest Key Management, RTMP/WHIP Hooks & Instant Kill-Switch Takedown.
 *
 * Security invariants:
 *   - Plaintext stream keys are NEVER stored in SQLite/Postgres; only HMAC-SHA256 digests
 *     + short prefix + key version are persisted.
 *   - Raw stream keys are revealed ONCE on create or rotate.
 *   - RTMP/WHIP hooks validate keys via `timingSafeHexEqual` and fail closed on TAKEDOWN.
 *   - Takedown atomically flips status -> TAKEDOWN, replaces stream_key_hash with a
 *     REVOKED sentinel so old keys can never reconnect, and returns an edge-purge directive.
 */

import { randomUUID } from "node:crypto";
import { generateStreamKey, hmacSha256Hex, timingSafeHexEqual } from "./crypto.mjs";
import { nowIso, withTransaction } from "./store.mjs";

const ALLOWED_PROTOCOLS = new Set(["RTMP", "WHIP", "SRT"]);

function hydrateLiveStream(row) {
  if (!row) return null;
  // Never expose stream_key_hash or any secret material in API DTOs
  return {
    id: row.id,
    channel_id: row.channel_id,
    title: row.title,
    ingest_protocol: row.ingest_protocol,
    status: row.status,
    stream_key_prefix: row.stream_key_prefix,
    stream_key_version: row.stream_key_version,
    rtmp_ingest_url: row.rtmp_ingest_url,
    whip_ingest_url: row.whip_ingest_url,
    ll_hls_playback_url: row.ll_hls_playback_url,
    started_at: row.started_at,
    ended_at: row.ended_at,
    takedown_reason: row.takedown_reason,
    takedown_actor_id: row.takedown_actor_id,
    takedown_at: row.takedown_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function createLiveStream(db, input = {}, { keySecret } = {}) {
  if (!keySecret) {
    throw new Error("keySecret is required for stream key hashing");
  }
  const channelId = String(input.channel_id ?? "").trim();
  const title = String(input.title ?? "").trim();
  if (!channelId || !title) {
    throw Object.assign(new Error("channel_id and title are required"), {
      status: 400,
      code: "MISSING_REQUIRED_FIELDS",
    });
  }

  const protocol = String(input.ingest_protocol ?? "RTMP").trim().toUpperCase();
  if (!ALLOWED_PROTOCOLS.has(protocol)) {
    throw Object.assign(new Error(`Unsupported ingest_protocol: ${protocol}`), {
      status: 400,
      code: "INVALID_INGEST_PROTOCOL",
    });
  }

  const id = input.id && String(input.id).trim() ? String(input.id).trim() : `live_${randomUUID()}`;
  const actorId = String(input.actor_id ?? channelId);
  const { rawKey, prefix } = generateStreamKey();
  const keyHash = hmacSha256Hex(keySecret, `${id}:${rawKey}`);
  const playbackBase = String(input.playback_base ?? process.env.QUANT_TUBE_PLAYBACK_BASE ?? "https://cdn.tube.quantrinity.in").replace(/\/+$/, "");
  const rtmpIngestUrl = `rtmp://ingest.tube.quantrinity.in:1935/live/${id}`;
  const whipIngestUrl = `https://ingest.tube.quantrinity.in/whip/${id}`;
  const llHlsPlaybackUrl = `${playbackBase}/live/${id}/index.m3u8`;
  const now = nowIso();

  return withTransaction(db, () => {
    const channel = db.prepare("SELECT * FROM channels WHERE id = ?").get(channelId);
    if (!channel || channel.status !== "ACTIVE") {
      throw Object.assign(new Error(`Active channel not found: ${channelId}`), {
        status: 404,
        code: "CHANNEL_NOT_FOUND",
      });
    }

    db.prepare(
      `INSERT INTO live_streams (
        id, channel_id, title, ingest_protocol, status,
        stream_key_hash, stream_key_prefix, stream_key_version,
        rtmp_ingest_url, whip_ingest_url, ll_hls_playback_url,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'IDLE', ?, ?, 1, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      channelId,
      title,
      protocol,
      keyHash,
      prefix,
      rtmpIngestUrl,
      whipIngestUrl,
      llHlsPlaybackUrl,
      now,
      now,
    );

    db.prepare(
      `INSERT INTO live_stream_events (id, stream_id, event_type, actor_id, reason, metadata_json, created_at)
       VALUES (?, ?, 'KEY_CREATED', ?, 'Initial stream key issued (reveal-once)', ?, ?)`,
    ).run(`lse_${randomUUID()}`, id, actorId, JSON.stringify({ key_version: 1, key_prefix: prefix }), now);

    return {
      stream: hydrateLiveStream(db.prepare("SELECT * FROM live_streams WHERE id = ?").get(id)),
      // Reveal-once plaintext key — caller must hand directly to broadcaster
      stream_key: rawKey,
    };
  });
}

export function rotateStreamKey(db, streamId, { keySecret, actorId = "creator:self" } = {}) {
  if (!keySecret) throw new Error("keySecret is required");

  return withTransaction(db, () => {
    const row = db.prepare("SELECT * FROM live_streams WHERE id = ?").get(streamId);
    if (!row) {
      throw Object.assign(new Error(`Live stream not found: ${streamId}`), {
        status: 404,
        code: "STREAM_NOT_FOUND",
      });
    }
    if (row.status === "TAKEDOWN") {
      throw Object.assign(new Error("Cannot rotate key for a stream under TAKEDOWN"), {
        status: 403,
        code: "STREAM_TAKEDOWN_ACTIVE",
      });
    }

    const { rawKey, prefix } = generateStreamKey();
    const keyHash = hmacSha256Hex(keySecret, `${streamId}:${rawKey}`);
    const nextVersion = row.stream_key_version + 1;
    const now = nowIso();

    db.prepare(
      `UPDATE live_streams
       SET stream_key_hash = ?, stream_key_prefix = ?, stream_key_version = ?, updated_at = ?
       WHERE id = ?`,
    ).run(keyHash, prefix, nextVersion, now, streamId);

    db.prepare(
      `INSERT INTO live_stream_events (id, stream_id, event_type, actor_id, reason, metadata_json, created_at)
       VALUES (?, ?, 'KEY_ROTATED', ?, 'Stream key rotated (previous key invalidated)', ?, ?)`,
    ).run(
      `lse_${randomUUID()}`,
      streamId,
      actorId,
      JSON.stringify({ key_version: nextVersion, key_prefix: prefix }),
      now,
    );

    return {
      stream: hydrateLiveStream(db.prepare("SELECT * FROM live_streams WHERE id = ?").get(streamId)),
      stream_key: rawKey,
    };
  });
}

export function handleIngestHook(
  db,
  { protocol = "RTMP", action = "publish", streamId, streamKey, edgeNode = "mediamtx-edge-1", keySecret } = {},
) {
  if (!keySecret) throw new Error("keySecret is required");
  const proto = String(protocol).trim().toUpperCase();
  const act = String(action).trim().toLowerCase();
  if (!ALLOWED_PROTOCOLS.has(proto)) {
    throw Object.assign(new Error(`Unsupported ingest protocol: ${proto}`), {
      status: 400,
      code: "INVALID_INGEST_PROTOCOL",
    });
  }
  if (act !== "publish" && act !== "unpublish") {
    throw Object.assign(new Error(`Unsupported hook action: ${act}`), {
      status: 400,
      code: "INVALID_HOOK_ACTION",
    });
  }
  if (!streamId || !streamKey) {
    throw Object.assign(new Error("stream_id and stream_key are required"), {
      status: 400,
      code: "MISSING_INGEST_CREDENTIALS",
    });
  }

  return withTransaction(db, () => {
    const row = db.prepare("SELECT * FROM live_streams WHERE id = ?").get(streamId);
    if (!row) {
      throw Object.assign(new Error(`Live stream not found: ${streamId}`), {
        status: 404,
        code: "STREAM_NOT_FOUND",
      });
    }
    if (row.status === "TAKEDOWN") {
      throw Object.assign(new Error(`Stream ${streamId} is under active emergency TAKEDOWN`), {
        status: 403,
        code: "STREAM_TAKEDOWN_ACTIVE",
      });
    }

    const candidateHash = hmacSha256Hex(keySecret, `${streamId}:${String(streamKey)}`);
    if (!timingSafeHexEqual(candidateHash, row.stream_key_hash)) {
      throw Object.assign(new Error("Invalid stream key"), {
        status: 401,
        code: "INVALID_STREAM_KEY",
      });
    }

    const now = nowIso();
    if (act === "publish") {
      db.prepare(
        `UPDATE live_streams
         SET status = 'LIVE', ingest_protocol = ?, started_at = COALESCE(started_at, ?), updated_at = ?
         WHERE id = ?`,
      ).run(proto, now, now, streamId);

      db.prepare(
        `INSERT INTO live_stream_events (id, stream_id, event_type, actor_id, reason, metadata_json, created_at)
         VALUES (?, ?, 'INGEST_START', ?, 'Broadcaster authenticated via ingest hook', ?, ?)`,
      ).run(
        `lse_${randomUUID()}`,
        streamId,
        `edge:${edgeNode}`,
        JSON.stringify({ protocol: proto, edge_node: edgeNode }),
        now,
      );

      const updated = hydrateLiveStream(db.prepare("SELECT * FROM live_streams WHERE id = ?").get(streamId));
      return {
        allowed: true,
        action: "publish",
        protocol: proto,
        stream: updated,
        nats_event: "quant.tube.stream.started.v1",
      };
    }

    db.prepare(
      `UPDATE live_streams
       SET status = 'ENDED', ended_at = ?, updated_at = ?
       WHERE id = ?`,
    ).run(now, now, streamId);

    db.prepare(
      `INSERT INTO live_stream_events (id, stream_id, event_type, actor_id, reason, metadata_json, created_at)
       VALUES (?, ?, 'INGEST_STOP', ?, 'Broadcaster stream unpublished', ?, ?)`,
    ).run(
      `lse_${randomUUID()}`,
      streamId,
      `edge:${edgeNode}`,
      JSON.stringify({ protocol: proto, edge_node: edgeNode }),
      now,
    );

    const updated = hydrateLiveStream(db.prepare("SELECT * FROM live_streams WHERE id = ?").get(streamId));
    return {
      allowed: true,
      action: "unpublish",
      protocol: proto,
      stream: updated,
      nats_event: "quant.tube.stream.ended.v1",
    };
  });
}

/**
 * Instant kill-switch takedown (ADR-020 / QuantAdmin 0ms emergency stop).
 * Revokes stream_key_hash immediately so active or subsequent RTMP/WHIP pushes fail closed.
 */
export function takedownStream(db, streamId, { reason, actorId = "admin:trust-safety" } = {}) {
  const cleanReason = String(reason ?? "").trim();
  if (!cleanReason) {
    throw Object.assign(new Error("takedown reason is required"), {
      status: 400,
      code: "MISSING_REASON",
    });
  }

  return withTransaction(db, () => {
    const row = db.prepare("SELECT * FROM live_streams WHERE id = ?").get(streamId);
    if (!row) {
      throw Object.assign(new Error(`Live stream not found: ${streamId}`), {
        status: 404,
        code: "STREAM_NOT_FOUND",
      });
    }

    const now = nowIso();
    const revokedHash = `REVOKED_${randomUUID()}`;

    db.prepare(
      `UPDATE live_streams
       SET status = 'TAKEDOWN',
           stream_key_hash = ?,
           takedown_reason = ?,
           takedown_actor_id = ?,
           takedown_at = ?,
           ended_at = COALESCE(ended_at, ?),
           updated_at = ?
       WHERE id = ?`,
    ).run(revokedHash, cleanReason, actorId, now, now, now, streamId);

    db.prepare(
      `INSERT INTO live_stream_events (id, stream_id, event_type, actor_id, reason, metadata_json, created_at)
       VALUES (?, ?, 'EMERGENCY_TAKEDOWN', ?, ?, ?, ?)`,
    ).run(
      `lse_${randomUUID()}`,
      streamId,
      actorId,
      cleanReason,
      JSON.stringify({ key_revoked: true, edge_purge_required: true }),
      now,
    );

    return {
      stream: hydrateLiveStream(db.prepare("SELECT * FROM live_streams WHERE id = ?").get(streamId)),
      kill_switch: {
        key_revoked: true,
        edge_purge_required: true,
        nats_event: "quant.tube.stream.takedown.v1",
      },
    };
  });
}

export function getLiveStream(db, streamId) {
  return hydrateLiveStream(db.prepare("SELECT * FROM live_streams WHERE id = ?").get(streamId));
}

export function listLiveStreams(db, { channelId, status, query } = {}) {
  const clauses = [];
  const params = [];
  if (channelId) {
    clauses.push("s.channel_id = ?");
    params.push(String(channelId).trim());
  }
  if (status) {
    clauses.push("s.status = ?");
    params.push(String(status).trim().toUpperCase());
  }
  if (query && String(query).trim()) {
    const q = `%${String(query).trim().toLowerCase()}%`;
    clauses.push("(LOWER(s.title) LIKE ? OR LOWER(c.display_name) LIKE ? OR LOWER(c.handle) LIKE ?)");
    params.push(q, q, q);
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows = db
    .prepare(
      `SELECT s.*, c.handle AS channel_handle, c.display_name AS channel_display_name
       FROM live_streams s
       JOIN channels c ON c.id = s.channel_id
       ${where}
       ORDER BY CASE s.status WHEN 'LIVE' THEN 0 WHEN 'IDLE' THEN 1 WHEN 'ENDED' THEN 2 ELSE 3 END, s.created_at DESC, s.id ASC`,
    )
    .all(...params);
  return rows.map((row) => ({
    ...hydrateLiveStream(row),
    channel_handle: row.channel_handle,
    channel_display_name: row.channel_display_name,
  }));
}

export function listLiveStreamEvents(db, streamId) {
  return db
    .prepare("SELECT * FROM live_stream_events WHERE stream_id = ? ORDER BY seq ASC")
    .all(streamId);
}
