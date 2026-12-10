/**
 * Creator Studio Watch-Time Ledger & Idempotent QuantPay Payout Batch Hook.
 *
 * - Records integer `watch_seconds`, `qualified_views`, and exact `BigInt` paise
 *   revenue splits (`creator_earning_paise + platform_fee_paise === gross_paise`).
 * - Compiles unsettled monetized watch-time rows into idempotent
 *   `quant.pay.payout.batch.v1` payout batches for QuantPay Core.
 * - Zero fund custody in quant-tube.
 */

import { randomUUID } from "node:crypto";
import {
  assertBasisPoints,
  assertNonNegativeInt,
  assertPositiveInt,
  canonicalJson,
  computeTdsSplit,
  sha256Hex,
  splitCreatorRevenue,
} from "./crypto.mjs";
import { nowIso, withTransaction } from "./store.mjs";

const ALLOWED_SURFACES = new Set(["QuanTube", "QuantChat", "Quanty", "QuantWave"]);

function hydrateBatch(row) {
  if (!row) return null;
  return {
    id: row.id,
    idempotency_key: row.idempotency_key,
    period_start: row.period_start,
    period_end: row.period_end,
    currency: row.currency,
    tds_bps: row.tds_bps,
    total_watch_seconds: row.total_watch_seconds,
    total_gross_paise: row.total_gross_paise,
    total_creator_payout_paise: row.total_creator_payout_paise,
    total_tds_paise: row.total_tds_paise,
    total_net_paise: row.total_net_paise,
    total_platform_fee_paise: row.total_platform_fee_paise,
    item_count: row.item_count,
    target_rail: row.target_rail,
    payload_sha256: row.payload_sha256,
    payload: JSON.parse(row.payload_json),
    status: row.status,
    created_at: row.created_at,
  };
}

export function recordWatchTime(db, input = {}) {
  const channelId = String(input.channel_id ?? "").trim();
  const vodId = input.vod_id ? String(input.vod_id).trim() : null;
  const streamId = input.stream_id ? String(input.stream_id).trim() : null;
  const viewerHash = String(input.viewer_hash ?? "anon").trim();
  const surface = String(input.surface ?? "QuanTube").trim();

  if (!channelId || (!vodId && !streamId)) {
    throw Object.assign(new Error("channel_id and either vod_id or stream_id are required"), {
      status: 400,
      code: "MISSING_REQUIRED_FIELDS",
    });
  }
  if (!ALLOWED_SURFACES.has(surface)) {
    throw Object.assign(new Error(`Unsupported surface: ${surface}`), {
      status: 400,
      code: "INVALID_SURFACE",
    });
  }

  const watchSeconds = assertPositiveInt(input.watch_seconds, "watch_seconds");
  const qualifiedViews =
    input.qualified_views === undefined ? 1 : assertNonNegativeInt(input.qualified_views, "qualified_views");
  const grossPaise = input.gross_paise === undefined ? 0 : assertNonNegativeInt(input.gross_paise, "gross_paise");
  const occurredAtMs =
    input.occurred_at_ms === undefined ? Date.now() : assertNonNegativeInt(input.occurred_at_ms, "occurred_at_ms");

  return withTransaction(db, () => {
    const channel = db.prepare("SELECT * FROM channels WHERE id = ?").get(channelId);
    if (!channel) {
      throw Object.assign(new Error(`Channel not found: ${channelId}`), {
        status: 404,
        code: "CHANNEL_NOT_FOUND",
      });
    }

    if (vodId) {
      const vod = db.prepare("SELECT id, channel_id, state FROM vod_assets WHERE id = ?").get(vodId);
      if (!vod || vod.channel_id !== channelId) {
        throw Object.assign(new Error(`VOD not found on channel ${channelId}: ${vodId}`), {
          status: 404,
          code: "VOD_NOT_FOUND",
        });
      }
      if (vod.state === "MODERATION_HOLD") {
        throw Object.assign(new Error(`Watch-time rejected: VOD ${vodId} is under MODERATION_HOLD`), {
          status: 403,
          code: "VOD_MODERATION_HOLD",
        });
      }
    }

    if (streamId) {
      const stream = db.prepare("SELECT id, channel_id, status FROM live_streams WHERE id = ?").get(streamId);
      if (!stream || stream.channel_id !== channelId) {
        throw Object.assign(new Error(`Live stream not found on channel ${channelId}: ${streamId}`), {
          status: 404,
          code: "STREAM_NOT_FOUND",
        });
      }
      if (stream.status === "TAKEDOWN") {
        throw Object.assign(new Error(`Watch-time rejected: stream ${streamId} is under TAKEDOWN`), {
          status: 403,
          code: "STREAM_TAKEDOWN_ACTIVE",
        });
      }
    }

    const { creatorEarningPaise, platformFeePaise } = splitCreatorRevenue(grossPaise, channel.rev_share_bps);
    const id = `wtl_${randomUUID()}`;
    const createdAt = nowIso();

    db.prepare(
      `INSERT INTO watch_time_ledger (
        id, channel_id, vod_id, stream_id, viewer_hash, surface,
        watch_seconds, qualified_views, gross_paise, creator_earning_paise,
        platform_fee_paise, occurred_at_ms, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      channelId,
      vodId,
      streamId,
      viewerHash,
      surface,
      watchSeconds,
      qualifiedViews,
      grossPaise,
      creatorEarningPaise,
      platformFeePaise,
      occurredAtMs,
      createdAt,
    );

    return db.prepare("SELECT * FROM watch_time_ledger WHERE id = ?").get(id);
  });
}

export function getCreatorStudioSummary(db, channelId) {
  const channel = db.prepare("SELECT * FROM channels WHERE id = ?").get(channelId);
  if (!channel) {
    throw Object.assign(new Error(`Channel not found: ${channelId}`), {
      status: 404,
      code: "CHANNEL_NOT_FOUND",
    });
  }

  const watchTotals = db
    .prepare(
      `SELECT
        COALESCE(SUM(watch_seconds), 0) AS total_watch_seconds,
        COALESCE(SUM(qualified_views), 0) AS total_qualified_views,
        COALESCE(SUM(gross_paise), 0) AS total_gross_paise,
        COALESCE(SUM(creator_earning_paise), 0) AS total_creator_earning_paise,
        COALESCE(SUM(platform_fee_paise), 0) AS total_platform_fee_paise
       FROM watch_time_ledger
       WHERE channel_id = ?`,
    )
    .get(channelId);

  const unsettledTotals = db
    .prepare(
      `SELECT COALESCE(SUM(wtl.creator_earning_paise), 0) AS unsettled_creator_earning_paise
       FROM watch_time_ledger wtl
       WHERE wtl.channel_id = ?
         AND wtl.gross_paise > 0
         AND NOT EXISTS (SELECT 1 FROM payout_batch_items pbi WHERE pbi.ledger_entry_id = wtl.id)`,
    )
    .get(channelId);

  const vodCountsRows = db
    .prepare("SELECT state, COUNT(*) AS cnt FROM vod_assets WHERE channel_id = ? GROUP BY state")
    .all(channelId);
  const vodCounts = {};
  for (const r of vodCountsRows) vodCounts[r.state] = r.cnt;

  const streamCountsRows = db
    .prepare("SELECT status, COUNT(*) AS cnt FROM live_streams WHERE channel_id = ? GROUP BY status")
    .all(channelId);
  const streamCounts = {};
  for (const r of streamCountsRows) streamCounts[r.status] = r.cnt;

  return {
    channel_id: channel.id,
    handle: channel.handle,
    owner_quant_id: channel.owner_quant_id,
    rev_share_bps: channel.rev_share_bps,
    daily_egress_budget_bytes: channel.daily_egress_budget_bytes,
    watch_time: {
      total_watch_seconds: watchTotals.total_watch_seconds,
      total_qualified_views: watchTotals.total_qualified_views,
      total_gross_paise: watchTotals.total_gross_paise,
      total_creator_earning_paise: watchTotals.total_creator_earning_paise,
      total_platform_fee_paise: watchTotals.total_platform_fee_paise,
      unsettled_creator_earning_paise: unsettledTotals.unsettled_creator_earning_paise,
    },
    vod_counts: vodCounts,
    live_stream_counts: streamCounts,
  };
}

/**
 * Idempotent QuantPay payout batch hook (`quant.pay.payout.batch.v1`).
 */
export function createCreatorPayoutBatch(
  db,
  { idempotencyKey, periodStart = "1970-01-01T00:00:00.000Z", periodEnd = nowIso(), tdsBps = 1000 } = {},
) {
  if (typeof idempotencyKey !== "string" || idempotencyKey.trim().length === 0) {
    throw Object.assign(new Error("Idempotency-Key is required for payout batch generation"), {
      status: 400,
      code: "MISSING_IDEMPOTENCY_KEY",
    });
  }
  assertBasisPoints(tdsBps, "tds_bps", 3_000);

  const key = idempotencyKey.trim();
  const normalizedParams = {
    periodStart: String(periodStart),
    periodEnd: String(periodEnd),
    tdsBps,
  };
  const requestHash = sha256Hex(canonicalJson(normalizedParams));

  return withTransaction(db, () => {
    const existing = db.prepare("SELECT * FROM payout_batches WHERE idempotency_key = ?").get(key);
    if (existing) {
      if (existing.request_hash !== requestHash) {
        throw Object.assign(
          new Error(`Idempotency-Key "${key}" already used with different payout parameters`),
          { status: 409, code: "IDEMPOTENCY_CONFLICT" },
        );
      }
      return {
        idempotentReplay: true,
        batch: hydrateBatch(existing),
      };
    }

    const unsettledRows = db
      .prepare(
        `SELECT wtl.*, c.owner_quant_id AS creator_id
         FROM watch_time_ledger wtl
         JOIN channels c ON c.id = wtl.channel_id
         WHERE wtl.gross_paise > 0
           AND wtl.created_at >= ? AND wtl.created_at <= ?
           AND NOT EXISTS (
             SELECT 1 FROM payout_batch_items pbi WHERE pbi.ledger_entry_id = wtl.id
           )
         ORDER BY wtl.seq ASC`,
      )
      .all(normalizedParams.periodStart, normalizedParams.periodEnd);

    const byCreator = new Map();
    for (const row of unsettledRows) {
      let bucket = byCreator.get(row.creator_id);
      if (!bucket) {
        bucket = {
          creator_id: row.creator_id,
          channel_ids: new Set(),
          watch_seconds: 0n,
          gross_paise: 0n,
          creator_earning_paise: 0n,
          platform_fee_paise: 0n,
          ledger_entry_ids: [],
          surfaces: new Set(),
        };
        byCreator.set(row.creator_id, bucket);
      }
      bucket.channel_ids.add(row.channel_id);
      bucket.watch_seconds += BigInt(row.watch_seconds);
      bucket.gross_paise += BigInt(row.gross_paise);
      bucket.creator_earning_paise += BigInt(row.creator_earning_paise);
      bucket.platform_fee_paise += BigInt(row.platform_fee_paise);
      bucket.ledger_entry_ids.push(row.id);
      bucket.surfaces.add(row.surface);
    }

    const items = [];
    let totalWatchSeconds = 0n;
    let totalGross = 0n;
    let totalCreatorPayout = 0n;
    let totalTds = 0n;
    let totalNet = 0n;
    let totalPlatformFee = 0n;

    for (const creatorId of [...byCreator.keys()].sort()) {
      const bucket = byCreator.get(creatorId);
      const creatorEarningPaise = Number(bucket.creator_earning_paise);
      const { tdsPaise, netPayoutPaise } = computeTdsSplit(creatorEarningPaise, tdsBps);

      totalWatchSeconds += bucket.watch_seconds;
      totalGross += bucket.gross_paise;
      totalCreatorPayout += bucket.creator_earning_paise;
      totalTds += BigInt(tdsPaise);
      totalNet += BigInt(netPayoutPaise);
      totalPlatformFee += bucket.platform_fee_paise;

      items.push({
        creator_id: creatorId,
        channel_ids: [...bucket.channel_ids].sort(),
        watch_seconds: Number(bucket.watch_seconds),
        gross_paise: Number(bucket.gross_paise),
        creator_earning_paise: creatorEarningPaise,
        tds_paise: tdsPaise,
        net_payout_paise: netPayoutPaise,
        platform_fee_paise: Number(bucket.platform_fee_paise),
        ledger_entry_count: bucket.ledger_entry_ids.length,
        ledger_entry_ids: bucket.ledger_entry_ids,
        surfaces: [...bucket.surfaces].sort(),
      });
    }

    const batchId = `tpay_${randomUUID()}`;
    const createdAt = nowIso();

    const quantPayPayload = {
      quantpay_contract: "quant.pay.payout.batch.v1",
      source_service: "quant-tube/tube-pipeline",
      batch_id: batchId,
      idempotency_key: key,
      target_rail: "QuantPay",
      mode: "SANDBOX_SETTLEMENT",
      requires_dual_approval: true,
      currency: "INR",
      tds_bps: tdsBps,
      period_start: normalizedParams.periodStart,
      period_end: normalizedParams.periodEnd,
      totals: {
        watch_seconds: Number(totalWatchSeconds),
        gross_paise: Number(totalGross),
        creator_earning_paise: Number(totalCreatorPayout),
        tds_paise: Number(totalTds),
        net_payout_paise: Number(totalNet),
        platform_fee_paise: Number(totalPlatformFee),
        creator_count: items.length,
        ledger_entry_count: unsettledRows.length,
      },
      items,
      generated_at: createdAt,
    };

    const payloadJson = canonicalJson(quantPayPayload);
    const payloadSha256 = sha256Hex(payloadJson);

    db.prepare(
      `INSERT INTO payout_batches (
        id, idempotency_key, request_hash, period_start, period_end, currency, tds_bps,
        total_watch_seconds, total_gross_paise, total_creator_payout_paise,
        total_tds_paise, total_net_paise, total_platform_fee_paise,
        item_count, target_rail, payload_sha256, payload_json, status, created_at
      ) VALUES (?, ?, ?, ?, ?, 'INR', ?, ?, ?, ?, ?, ?, ?, ?, 'QuantPay', ?, ?, 'READY_FOR_QUANTPAY', ?)`,
    ).run(
      batchId,
      key,
      requestHash,
      normalizedParams.periodStart,
      normalizedParams.periodEnd,
      tdsBps,
      Number(totalWatchSeconds),
      Number(totalGross),
      Number(totalCreatorPayout),
      Number(totalTds),
      Number(totalNet),
      Number(totalPlatformFee),
      unsettledRows.length,
      payloadSha256,
      payloadJson,
      createdAt,
    );

    const insertItem = db.prepare(
      `INSERT INTO payout_batch_items (
        id, batch_id, ledger_entry_id, channel_id, creator_id, watch_seconds,
        gross_paise, creator_earning_paise, tds_paise, net_payout_paise, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    for (const creatorItem of items) {
      const rowsForCreator = unsettledRows.filter((r) => r.creator_id === creatorItem.creator_id);
      let remainingTds = creatorItem.tds_paise;
      for (let i = 0; i < rowsForCreator.length; i += 1) {
        const er = rowsForCreator[i];
        const isLast = i === rowsForCreator.length - 1;
        const rowTds = isLast
          ? remainingTds
          : Math.min(remainingTds, computeTdsSplit(er.creator_earning_paise, tdsBps).tdsPaise);
        remainingTds -= rowTds;
        const rowNet = er.creator_earning_paise - rowTds;
        insertItem.run(
          `tpbi_${randomUUID()}`,
          batchId,
          er.id,
          er.channel_id,
          er.creator_id,
          er.watch_seconds,
          er.gross_paise,
          er.creator_earning_paise,
          rowTds,
          rowNet,
          createdAt,
        );
      }
    }

    return {
      idempotentReplay: false,
      batch: hydrateBatch(db.prepare("SELECT * FROM payout_batches WHERE id = ?").get(batchId)),
    };
  });
}

export function getCreatorPayoutBatch(db, batchId) {
  return hydrateBatch(db.prepare("SELECT * FROM payout_batches WHERE id = ?").get(batchId));
}

export function listCreatorPayoutBatches(db) {
  return db.prepare("SELECT * FROM payout_batches ORDER BY seq ASC").all().map(hydrateBatch);
}
