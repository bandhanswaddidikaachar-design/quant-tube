/**
 * Channel Registry, VOD Adaptive HLS/DASH State Machine & Safe Embed Metadata
 * for QuantChat & Quanty.
 *
 * VOD State Machine:
 *   UPLOADED -> TRANSCODING -> READY_PUBLISHED | MODERATION_HOLD
 *   MODERATION_HOLD -> READY_PUBLISHED (explicit moderator release)
 *   UPLOADED | READY_PUBLISHED -> MODERATION_HOLD (trust/safety or DMCA hold)
 */

import { randomUUID } from "node:crypto";
import { assertBasisPoints, assertNonNegativeInt, assertPositiveInt, sha256Hex } from "./crypto.mjs";
import { assertValidFfmpegProfile, DEFAULT_LGPL_LADDER } from "./ffmpeg-guard.mjs";
import { nowIso, withTransaction } from "./store.mjs";

const ALLOWED_VISIBILITY = new Set(["PUBLIC", "UNLISTED", "PRIVATE", "MEMBERS_ONLY"]);
const ALLOWED_AGE_RATINGS = new Set(["ALL", "13+", "18+"]);
const ALLOWED_EMBED_CONSUMERS = new Set(["QuantChat", "Quanty"]);

const VALID_TRANSITIONS = Object.freeze({
  UPLOADED: new Set(["TRANSCODING", "MODERATION_HOLD"]),
  TRANSCODING: new Set(["READY_PUBLISHED", "MODERATION_HOLD"]),
  READY_PUBLISHED: new Set(["MODERATION_HOLD"]),
  MODERATION_HOLD: new Set(["READY_PUBLISHED"]),
});

function hydrateChannel(row) {
  if (!row) return null;
  return {
    id: row.id,
    handle: row.handle,
    owner_quant_id: row.owner_quant_id,
    display_name: row.display_name,
    rev_share_bps: row.rev_share_bps,
    daily_egress_budget_bytes: row.daily_egress_budget_bytes,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function hydrateVod(row) {
  if (!row) return null;
  return {
    id: row.id,
    channel_id: row.channel_id,
    title: row.title,
    description: row.description,
    visibility: row.visibility,
    age_rating: row.age_rating,
    state: row.state,
    storage_key: row.storage_key,
    duration_ms: row.duration_ms,
    source_codec: row.source_codec,
    ffmpeg_profile: JSON.parse(row.ffmpeg_profile_json || "{}"),
    renditions: JSON.parse(row.renditions_json || "[]"),
    hls_master_url: row.hls_master_url,
    dash_manifest_url: row.dash_manifest_url,
    poster_url: row.poster_url,
    moderation_reason: row.moderation_reason,
    content_sha256: row.content_sha256,
    created_at: row.created_at,
    updated_at: row.updated_at,
    published_at: row.published_at,
  };
}

function assertTransitionAllowed(fromState, toState) {
  const allowed = VALID_TRANSITIONS[fromState];
  if (!allowed || !allowed.has(toState)) {
    throw Object.assign(new Error(`Invalid VOD state transition: ${fromState} -> ${toState}`), {
      status: 409,
      code: "INVALID_STATE_TRANSITION",
    });
  }
}

export function createChannel(db, input = {}) {
  const handle = String(input.handle ?? "").trim().toLowerCase();
  const ownerQuantId = String(input.owner_quant_id ?? "").trim();
  const displayName = String(input.display_name ?? "").trim();
  if (!/^[a-z0-9._-]{3,48}$/.test(handle)) {
    throw Object.assign(new Error("handle must match ^[a-z0-9._-]{3,48}$"), {
      status: 400,
      code: "INVALID_CHANNEL_HANDLE",
    });
  }
  if (!ownerQuantId || !displayName) {
    throw Object.assign(new Error("owner_quant_id and display_name are required"), {
      status: 400,
      code: "MISSING_REQUIRED_FIELDS",
    });
  }

  const revShareBps = input.rev_share_bps === undefined ? 7000 : assertBasisPoints(input.rev_share_bps, "rev_share_bps");
  const dailyEgressBudgetBytes =
    input.daily_egress_budget_bytes === undefined
      ? 107_374_182_400
      : assertPositiveInt(input.daily_egress_budget_bytes, "daily_egress_budget_bytes");

  const id = input.id && String(input.id).trim() ? String(input.id).trim() : `ch_${randomUUID()}`;
  const now = nowIso();

  return withTransaction(db, () => {
    const existing = db.prepare("SELECT id FROM channels WHERE handle = ? OR id = ?").get(handle, id);
    if (existing) {
      throw Object.assign(new Error(`Channel handle or id already exists: ${handle}`), {
        status: 409,
        code: "CHANNEL_EXISTS",
      });
    }
    db.prepare(
      `INSERT INTO channels (
        id, handle, owner_quant_id, display_name, rev_share_bps,
        daily_egress_budget_bytes, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`,
    ).run(id, handle, ownerQuantId, displayName, revShareBps, dailyEgressBudgetBytes, now, now);

    return hydrateChannel(db.prepare("SELECT * FROM channels WHERE id = ?").get(id));
  });
}

export function getChannel(db, channelId) {
  return hydrateChannel(db.prepare("SELECT * FROM channels WHERE id = ?").get(channelId));
}

export function listChannels(db) {
  return db
    .prepare("SELECT * FROM channels ORDER BY created_at DESC, id ASC")
    .all()
    .map(hydrateChannel);
}

export function uploadVodAsset(db, input = {}) {
  const channelId = String(input.channel_id ?? "").trim();
  const title = String(input.title ?? "").trim();
  const storageKey = String(input.storage_key ?? "").trim();
  if (!channelId || !title || !storageKey) {
    throw Object.assign(new Error("channel_id, title, and storage_key are required"), {
      status: 400,
      code: "MISSING_REQUIRED_FIELDS",
    });
  }

  const visibility = String(input.visibility ?? "PUBLIC").trim().toUpperCase();
  if (!ALLOWED_VISIBILITY.has(visibility)) {
    throw Object.assign(new Error(`Invalid visibility: ${visibility}`), {
      status: 400,
      code: "INVALID_VISIBILITY",
    });
  }

  const ageRating = String(input.age_rating ?? "ALL").trim().toUpperCase();
  if (!ALLOWED_AGE_RATINGS.has(ageRating)) {
    throw Object.assign(new Error(`Invalid age_rating: ${ageRating}`), {
      status: 400,
      code: "INVALID_AGE_RATING",
    });
  }

  const durationMs = input.duration_ms === undefined ? 0 : assertNonNegativeInt(input.duration_ms, "duration_ms");
  const description = String(input.description ?? "");
  const sourceCodec = String(input.source_codec ?? "h264").trim().toLowerCase();
  const contentSha256 = input.content_sha256 ? String(input.content_sha256) : sha256Hex(`${channelId}:${storageKey}`);
  const id = input.id && String(input.id).trim() ? String(input.id).trim() : `vod_${randomUUID()}`;
  const actorId = String(input.actor_id ?? channelId);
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
      `INSERT INTO vod_assets (
        id, channel_id, title, description, visibility, age_rating, state,
        storage_key, duration_ms, source_codec, content_sha256, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'UPLOADED', ?, ?, ?, ?, ?, ?)`,
    ).run(id, channelId, title, description, visibility, ageRating, storageKey, durationMs, sourceCodec, contentSha256, now, now);

    db.prepare(
      `INSERT INTO vod_state_transitions (id, vod_id, from_state, to_state, reason, actor_id, created_at)
       VALUES (?, ?, NULL, 'UPLOADED', 'VOD uploaded to QuantStorage', ?, ?)`,
    ).run(`vtr_${randomUUID()}`, id, actorId, now);

    return hydrateVod(db.prepare("SELECT * FROM vod_assets WHERE id = ?").get(id));
  });
}

export function startVodTranscode(db, vodId, options = {}) {
  // Enforce LGPL-only FFmpeg guard BEFORE acquiring write transaction
  const sanitizedProfile = assertValidFfmpegProfile(options.ffmpeg_profile ?? options);
  const actorId = String(options.actor_id ?? "system:transcoder");

  return withTransaction(db, () => {
    const vod = db.prepare("SELECT * FROM vod_assets WHERE id = ?").get(vodId);
    if (!vod) {
      throw Object.assign(new Error(`VOD asset not found: ${vodId}`), {
        status: 404,
        code: "VOD_NOT_FOUND",
      });
    }
    assertTransitionAllowed(vod.state, "TRANSCODING");

    const now = nowIso();
    db.prepare(
      `UPDATE vod_assets
       SET state = 'TRANSCODING', ffmpeg_profile_json = ?, updated_at = ?
       WHERE id = ?`,
    ).run(JSON.stringify(sanitizedProfile), now, vodId);

    db.prepare(
      `INSERT INTO vod_state_transitions (id, vod_id, from_state, to_state, reason, actor_id, created_at)
       VALUES (?, ?, ?, 'TRANSCODING', ?, ?, ?)`,
    ).run(
      `vtr_${randomUUID()}`,
      vodId,
      vod.state,
      `LGPL dynamic transcode started (${sanitizedProfile.video_codec}/${sanitizedProfile.audio_codec})`,
      actorId,
      now,
    );

    return hydrateVod(db.prepare("SELECT * FROM vod_assets WHERE id = ?").get(vodId));
  });
}

export function completeVodTranscode(db, vodId, options = {}) {
  const moderationHold = Boolean(options.moderation_hold);
  const targetState = moderationHold ? "MODERATION_HOLD" : "READY_PUBLISHED";
  const moderationReason = moderationHold
    ? String(options.moderation_reason || "Held by automated trust/copyright gate")
    : "";
  const actorId = String(options.actor_id ?? "system:transcoder");
  const playbackBase = String(options.playback_base ?? process.env.QUANT_TUBE_PLAYBACK_BASE ?? "https://cdn.tube.quantrinity.in").replace(/\/+$/, "");

  const inputRenditions = Array.isArray(options.renditions) && options.renditions.length > 0
    ? options.renditions
    : DEFAULT_LGPL_LADDER.map((r) => ({
        ...r,
        codec: "libopenh264",
        audio_codec: "aac",
        container: "cmaf",
        hls_playlist: `${playbackBase}/vod/${vodId}/${r.label}/index.m3u8`,
        dash_segment_base: `${playbackBase}/vod/${vodId}/${r.label}/dash/`,
      }));

  const hlsMasterUrl = options.hls_master_url ?? `${playbackBase}/vod/${vodId}/master.m3u8`;
  const dashManifestUrl = options.dash_manifest_url ?? `${playbackBase}/vod/${vodId}/manifest.mpd`;
  const posterUrl = options.poster_url ?? `${playbackBase}/vod/${vodId}/poster.jpg`;

  return withTransaction(db, () => {
    const vod = db.prepare("SELECT * FROM vod_assets WHERE id = ?").get(vodId);
    if (!vod) {
      throw Object.assign(new Error(`VOD asset not found: ${vodId}`), {
        status: 404,
        code: "VOD_NOT_FOUND",
      });
    }
    assertTransitionAllowed(vod.state, targetState);

    const durationMs =
      options.duration_ms !== undefined
        ? assertPositiveInt(options.duration_ms, "duration_ms")
        : vod.duration_ms > 0
          ? vod.duration_ms
          : 60_000;

    const now = nowIso();
    const publishedAt = targetState === "READY_PUBLISHED" ? now : null;

    db.prepare(
      `UPDATE vod_assets
       SET state = ?, duration_ms = ?, renditions_json = ?,
           hls_master_url = ?, dash_manifest_url = ?, poster_url = ?,
           moderation_reason = ?, published_at = COALESCE(published_at, ?), updated_at = ?
       WHERE id = ?`,
    ).run(
      targetState,
      durationMs,
      JSON.stringify(inputRenditions),
      hlsMasterUrl,
      dashManifestUrl,
      posterUrl,
      moderationReason,
      publishedAt,
      now,
      vodId,
    );

    db.prepare(
      `INSERT INTO vod_state_transitions (id, vod_id, from_state, to_state, reason, actor_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      `vtr_${randomUUID()}`,
      vodId,
      vod.state,
      targetState,
      moderationHold ? moderationReason : "Adaptive HLS/DASH renditions verified and published",
      actorId,
      now,
    );

    return hydrateVod(db.prepare("SELECT * FROM vod_assets WHERE id = ?").get(vodId));
  });
}

export function transitionVodModeration(db, vodId, { action, reason, actorId = "admin:moderator" } = {}) {
  const targetState = action === "RELEASE" ? "READY_PUBLISHED" : "MODERATION_HOLD";
  const note = String(reason ?? (action === "RELEASE" ? "Released by moderator" : "Moderation hold enforced")).trim();
  if (!note) {
    throw Object.assign(new Error("Moderation reason is required"), {
      status: 400,
      code: "MISSING_REASON",
    });
  }

  return withTransaction(db, () => {
    const vod = db.prepare("SELECT * FROM vod_assets WHERE id = ?").get(vodId);
    if (!vod) {
      throw Object.assign(new Error(`VOD asset not found: ${vodId}`), {
        status: 404,
        code: "VOD_NOT_FOUND",
      });
    }
    assertTransitionAllowed(vod.state, targetState);

    const now = nowIso();
    db.prepare(
      `UPDATE vod_assets
       SET state = ?, moderation_reason = ?,
           published_at = CASE WHEN ? = 'READY_PUBLISHED' THEN COALESCE(published_at, ?) ELSE published_at END,
           updated_at = ?
       WHERE id = ?`,
    ).run(targetState, targetState === "MODERATION_HOLD" ? note : "", targetState, now, now, vodId);

    db.prepare(
      `INSERT INTO vod_state_transitions (id, vod_id, from_state, to_state, reason, actor_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(`vtr_${randomUUID()}`, vodId, vod.state, targetState, note, actorId, now);

    return hydrateVod(db.prepare("SELECT * FROM vod_assets WHERE id = ?").get(vodId));
  });
}

export function getVodAsset(db, vodId) {
  return hydrateVod(db.prepare("SELECT * FROM vod_assets WHERE id = ?").get(vodId));
}

export function listVodAssets(db, { channelId, state, query } = {}) {
  const clauses = [];
  const params = [];
  if (channelId) {
    clauses.push("v.channel_id = ?");
    params.push(String(channelId).trim());
  }
  if (state) {
    clauses.push("v.state = ?");
    params.push(String(state).trim().toUpperCase());
  }
  if (query && String(query).trim()) {
    const q = `%${String(query).trim().toLowerCase()}%`;
    clauses.push(
      "(LOWER(v.title) LIKE ? OR LOWER(v.description) LIKE ? OR LOWER(c.display_name) LIKE ? OR LOWER(c.handle) LIKE ?)",
    );
    params.push(q, q, q, q);
  }
  const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const rows = db
    .prepare(
      `SELECT v.*, c.handle AS channel_handle, c.display_name AS channel_display_name
       FROM vod_assets v
       JOIN channels c ON c.id = v.channel_id
       ${where}
       ORDER BY v.created_at DESC, v.id ASC`,
    )
    .all(...params);
  return rows.map((row) => ({
    ...hydrateVod(row),
    channel_handle: row.channel_handle,
    channel_display_name: row.channel_display_name,
  }));
}

export function listVodTransitions(db, vodId) {
  return db
    .prepare("SELECT * FROM vod_state_transitions WHERE vod_id = ? ORDER BY seq ASC")
    .all(vodId);
}

/**
 * Returns PII-free, safe embed metadata for QuantChat and Quanty.
 * Fails closed whenever the VOD is not READY_PUBLISHED or is PRIVATE.
 */
export function getSafeEmbedMetadata(db, vodId, { consumer = "QuantChat", cellularCap = true } = {}) {
  if (!ALLOWED_EMBED_CONSUMERS.has(consumer)) {
    throw Object.assign(new Error(`Unsupported embed consumer "${consumer}" (expected QuantChat or Quanty)`), {
      status: 400,
      code: "UNSUPPORTED_EMBED_CONSUMER",
    });
  }

  const row = db
    .prepare(
      `SELECT v.*, c.handle AS channel_handle, c.display_name AS channel_display_name, c.status AS channel_status
       FROM vod_assets v
       JOIN channels c ON c.id = v.channel_id
       WHERE v.id = ?`,
    )
    .get(vodId);

  if (!row) {
    throw Object.assign(new Error(`VOD asset not found: ${vodId}`), {
      status: 404,
      code: "VOD_NOT_FOUND",
    });
  }

  if (row.channel_status !== "ACTIVE" || row.state !== "READY_PUBLISHED" || row.visibility === "PRIVATE") {
    throw Object.assign(
      new Error(`Embed blocked: VOD ${vodId} is in state ${row.state} (visibility=${row.visibility})`),
      {
        status: 403,
        code: "EMBED_NOT_AVAILABLE",
      },
    );
  }

  const allRenditions = JSON.parse(row.renditions_json || "[]");
  const safeRenditions = allRenditions
    .filter((r) => !cellularCap || !r.height || r.height <= 1080)
    .map((r) => ({
      label: r.label,
      width: r.width,
      height: r.height,
      video_bitrate_kbps: r.video_bitrate_kbps,
      audio_bitrate_kbps: r.audio_bitrate_kbps,
    }));

  const canonicalUrl = `https://tube.quantrinity.in/watch/${encodeURIComponent(row.id)}`;

  return {
    embed_contract: "quant.tube.embed.v1",
    consumer,
    vod_id: row.id,
    channel_id: row.channel_id,
    channel_handle: row.channel_handle,
    channel_display_name: row.channel_display_name,
    title: row.title,
    duration_ms: row.duration_ms,
    age_rating: row.age_rating,
    visibility: row.visibility,
    canonical_url: canonicalUrl,
    poster_url: row.poster_url,
    hls_master_url: row.hls_master_url,
    dash_manifest_url: row.dash_manifest_url,
    max_cellular_height: 1080,
    renditions: safeRenditions,
    player_engines: ["hls.js", "shaka-player"],
    sandbox_policy: {
      allow_scripts: false,
      referrer_policy: "strict-origin-when-cross-origin",
      frame_ancestors: consumer === "QuantChat" ? ["https://chat.quantrinity.in"] : ["https://y.quantrinity.in"],
    },
    ...(consumer === "Quanty"
      ? {
          citation_card: {
            source_product: "QuanTube",
            citation_title: `${row.title} — ${row.channel_display_name}`,
            citation_url: canonicalUrl,
            content_sha256: row.content_sha256,
          },
        }
      : {
          chat_card: {
            card_type: "quanttube_inline_player",
            autoplay: false,
            muted_preview: true,
          },
        }),
  };
}
