/**
 * QuanTube Control Plane — Zero-Dependency Node 24 ESM HTTP Server (ADR-011, ADR-031).
 */

import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath, URL } from "node:url";

import { validateFfmpegProfile } from "./ffmpeg-guard.mjs";
import {
  createLiveStream,
  getLiveStream,
  handleIngestHook,
  listLiveStreamEvents,
  listLiveStreams,
  rotateStreamKey,
  takedownStream,
} from "./live.mjs";
import { openStore } from "./store.mjs";
import {
  createCreatorPayoutBatch,
  getCreatorPayoutBatch,
  getCreatorStudioSummary,
  listCreatorPayoutBatches,
  recordWatchTime,
} from "./studio.mjs";
import {
  completeVodTranscode,
  createChannel,
  getChannel,
  getSafeEmbedMetadata,
  getVodAsset,
  listChannels,
  listVodAssets,
  listVodTransitions,
  startVodTranscode,
  transitionVodModeration,
  uploadVodAsset,
} from "./vod.mjs";

const MAX_BODY_BYTES = 1024 * 1024;
const DEFAULT_WEB_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../../apps/web");

const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: https:",
  "media-src 'self' https: blob:",
  "connect-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join("; ");

const STATIC_ASSETS = new Map([
  ["/", { file: "index.html", contentType: "text/html; charset=utf-8", cacheControl: "no-cache" }],
  ["/index.html", { file: "index.html", contentType: "text/html; charset=utf-8", cacheControl: "no-cache" }],
  ["/live", { file: "index.html", contentType: "text/html; charset=utf-8", cacheControl: "no-cache" }],
  ["/studio", { file: "index.html", contentType: "text/html; charset=utf-8", cacheControl: "no-cache" }],
  ["/styles.css", { file: "styles.css", contentType: "text/css; charset=utf-8", cacheControl: "no-cache" }],
  ["/app.mjs", { file: "app.mjs", contentType: "application/javascript; charset=utf-8", cacheControl: "no-cache" }],
  ["/favicon.svg", { file: "favicon.svg", contentType: "image/svg+xml; charset=utf-8", cacheControl: "public, max-age=3600" }],
]);

function applySecurityHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Security-Policy", CSP_HEADER);
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("X-QuantTube-FFmpeg-Mode", "LGPL_DYNAMIC_ONLY");
}

function isIsolatedOpsPath(pathname) {
  return (
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/ops" ||
    pathname.startsWith("/ops/") ||
    pathname === "/v1/admin" ||
    pathname.startsWith("/v1/admin/")
  );
}

function resolveStaticAsset(pathname) {
  if (pathname.includes("..") || pathname.includes("\0")) return null;
  if (STATIC_ASSETS.has(pathname)) return STATIC_ASSETS.get(pathname);
  if (/^\/watch\/[a-zA-Z0-9._-]+$/.test(pathname)) {
    return STATIC_ASSETS.get("/index.html");
  }
  return null;
}

async function sendStaticFile(res, method, webRoot, asset) {
  const filePath = resolve(webRoot, asset.file);
  const content = await readFile(filePath);
  applySecurityHeaders(res);
  res.writeHead(200, {
    "content-type": asset.contentType,
    "content-length": content.byteLength,
    "cache-control": asset.cacheControl,
  });
  if (method === "HEAD") {
    res.end();
    return;
  }
  res.end(content);
}

function sendJson(res, status, body, extraHeaders = {}) {
  applySecurityHeaders(res);
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store",
  });
  res.end(payload);
}

function readJson(req) {
  return new Promise((resolvePromise, rejectPromise) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        rejectPromise(
          Object.assign(new Error("Request payload too large"), {
            status: 413,
            code: "PAYLOAD_TOO_LARGE",
          }),
        );
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) return resolvePromise({});
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          return rejectPromise(
            Object.assign(new Error("JSON body must be an object"), {
              status: 400,
              code: "INVALID_JSON",
            }),
          );
        }
        return resolvePromise(parsed);
      } catch {
        return rejectPromise(
          Object.assign(new Error("Malformed JSON body"), {
            status: 400,
            code: "INVALID_JSON",
          }),
        );
      }
    });
    req.on("error", rejectPromise);
  });
}

function sendError(res, err) {
  const status = Number.isInteger(err?.status) ? err.status : 500;
  const code = err?.code || "INTERNAL_ERROR";
  sendJson(res, status, {
    error: code,
    code,
    message: err?.message || "Unexpected error",
    ...(Array.isArray(err?.violations) ? { violations: err.violations } : {}),
  });
}

export function createTubePipelineServer(options = {}) {
  const dbPath =
    options.dbPath ??
    process.env.QUANT_TUBE_DB_PATH ??
    resolve(process.cwd(), "data/quant-tube-pipeline.sqlite");
  const webRoot = options.webRoot ?? DEFAULT_WEB_ROOT;
  const db = openStore(dbPath);
  const keySecret =
    options.keySecret ??
    process.env.QUANT_TUBE_KEY_SECRET ??
    randomBytes(32).toString("hex");

  const server = createServer(async (req, res) => {
    try {
      const rawUrl = req.url || "/";
      if (rawUrl.includes("..") || /%2e%2e/i.test(rawUrl) || rawUrl.includes("\0")) {
        return sendJson(res, 404, { error: "NOT_FOUND", code: "NOT_FOUND" });
      }
      const url = new URL(rawUrl, "http://127.0.0.1");
      const method = req.method || "GET";
      const path = url.pathname;

      if (isIsolatedOpsPath(path)) {
        return sendJson(res, 404, { error: "NOT_FOUND", code: "NOT_FOUND", path });
      }

      if (method === "GET" || method === "HEAD") {
        const asset = resolveStaticAsset(path);
        if (asset) {
          return await sendStaticFile(res, method, webRoot, asset);
        }
      }

      if (method === "GET" && path === "/healthz") {
        const modeRow = db.prepare("PRAGMA journal_mode;").get();
        return sendJson(res, 200, {
          ok: true,
          service: "quant-tube/tube-pipeline",
          sqlite_journal_mode: modeRow?.journal_mode || "unknown",
          ffmpeg_policy: "LGPL_DYNAMIC_ONLY",
          embed_consumers: ["QuantChat", "Quanty"],
        });
      }

      if (method === "POST" && path === "/v1/ffmpeg/validate") {
        const body = await readJson(req);
        const result = validateFfmpegProfile(body);
        return sendJson(res, result.ok ? 200 : 422, result);
      }

      if (method === "GET" && path === "/v1/channels") {
        return sendJson(res, 200, { channels: listChannels(db) });
      }

      if (method === "POST" && path === "/v1/channels") {
        const body = await readJson(req);
        const channel = createChannel(db, body);
        return sendJson(res, 201, { channel });
      }

      const channelGetMatch = /^\/v1\/channels\/([^/]+)$/.exec(path);
      if (method === "GET" && channelGetMatch) {
        const channel = getChannel(db, decodeURIComponent(channelGetMatch[1]));
        if (!channel) return sendJson(res, 404, { error: "CHANNEL_NOT_FOUND", code: "CHANNEL_NOT_FOUND" });
        return sendJson(res, 200, { channel });
      }

      const studioSummaryMatch = /^\/v1\/studio\/channels\/([^/]+)\/summary$/.exec(path);
      if (method === "GET" && studioSummaryMatch) {
        const summary = getCreatorStudioSummary(db, decodeURIComponent(studioSummaryMatch[1]));
        return sendJson(res, 200, { summary });
      }

      if (method === "GET" && path === "/v1/vod") {
        const vods = listVodAssets(db, {
          channelId: url.searchParams.get("channel_id") || undefined,
          state: url.searchParams.get("state") || undefined,
          query: url.searchParams.get("q") || undefined,
        });
        return sendJson(res, 200, { vods });
      }

      if (method === "POST" && path === "/v1/vod") {
        const body = await readJson(req);
        const vod = uploadVodAsset(db, body);
        return sendJson(res, 201, { vod });
      }

      const vodGetMatch = /^\/v1\/vod\/([^/]+)$/.exec(path);
      if (method === "GET" && vodGetMatch) {
        const vodId = decodeURIComponent(vodGetMatch[1]);
        const vod = getVodAsset(db, vodId);
        if (!vod) return sendJson(res, 404, { error: "VOD_NOT_FOUND", code: "VOD_NOT_FOUND" });
        return sendJson(res, 200, { vod, transitions: listVodTransitions(db, vodId) });
      }

      const vodTranscodeMatch = /^\/v1\/vod\/([^/]+)\/transcode$/.exec(path);
      if (method === "POST" && vodTranscodeMatch) {
        const body = await readJson(req);
        const vod = startVodTranscode(db, decodeURIComponent(vodTranscodeMatch[1]), body);
        return sendJson(res, 200, { vod });
      }

      const vodCompleteMatch = /^\/v1\/vod\/([^/]+)\/complete$/.exec(path);
      if (method === "POST" && vodCompleteMatch) {
        const body = await readJson(req);
        const vod = completeVodTranscode(db, decodeURIComponent(vodCompleteMatch[1]), body);
        return sendJson(res, 200, { vod });
      }

      const vodModerateMatch = /^\/v1\/vod\/([^/]+)\/moderation$/.exec(path);
      if (method === "POST" && vodModerateMatch) {
        const body = await readJson(req);
        const vod = transitionVodModeration(db, decodeURIComponent(vodModerateMatch[1]), {
          action: body.action,
          reason: body.reason,
          actorId: body.actor_id,
        });
        return sendJson(res, 200, { vod });
      }

      const vodEmbedMatch = /^\/v1\/embed\/vod\/([^/]+)$/.exec(path);
      if (method === "GET" && vodEmbedMatch) {
        const consumer = url.searchParams.get("consumer") || "QuantChat";
        const cellularCap = url.searchParams.get("cellular_cap") !== "false";
        const embed = getSafeEmbedMetadata(db, decodeURIComponent(vodEmbedMatch[1]), {
          consumer,
          cellularCap,
        });
        return sendJson(res, 200, { embed });
      }

      if (method === "GET" && path === "/v1/live/streams") {
        const streams = listLiveStreams(db, {
          channelId: url.searchParams.get("channel_id") || undefined,
          status: url.searchParams.get("status") || undefined,
          query: url.searchParams.get("q") || undefined,
        });
        return sendJson(res, 200, { streams });
      }

      if (method === "POST" && path === "/v1/live/streams") {
        const body = await readJson(req);
        const created = createLiveStream(db, body, { keySecret });
        return sendJson(res, 201, created);
      }

      const liveGetMatch = /^\/v1\/live\/streams\/([^/]+)$/.exec(path);
      if (method === "GET" && liveGetMatch) {
        const streamId = decodeURIComponent(liveGetMatch[1]);
        const stream = getLiveStream(db, streamId);
        if (!stream) return sendJson(res, 404, { error: "STREAM_NOT_FOUND", code: "STREAM_NOT_FOUND" });
        return sendJson(res, 200, { stream, events: listLiveStreamEvents(db, streamId) });
      }

      const liveRotateMatch = /^\/v1\/live\/streams\/([^/]+)\/rotate-key$/.exec(path);
      if (method === "POST" && liveRotateMatch) {
        const body = await readJson(req);
        const rotated = rotateStreamKey(db, decodeURIComponent(liveRotateMatch[1]), {
          keySecret,
          actorId: body.actor_id,
        });
        return sendJson(res, 200, rotated);
      }

      const liveHookMatch = /^\/v1\/live\/hooks\/(rtmp|whip|mediamtx|srs)$/.exec(path);
      if (method === "POST" && liveHookMatch) {
        const body = await readJson(req);
        const hookSource = liveHookMatch[1].toUpperCase();
        const protocol = body.protocol || (hookSource === "WHIP" ? "WHIP" : "RTMP");
        const result = handleIngestHook(db, {
          protocol,
          action: body.action || "publish",
          streamId: body.stream_id,
          streamKey: body.stream_key,
          edgeNode: body.edge_node || `${liveHookMatch[1]}-edge-1`,
          keySecret,
        });
        return sendJson(res, 200, result);
      }

      const liveTakedownMatch = /^\/v1\/live\/streams\/([^/]+)\/takedown$/.exec(path);
      if (method === "POST" && liveTakedownMatch) {
        const body = await readJson(req);
        const result = takedownStream(db, decodeURIComponent(liveTakedownMatch[1]), {
          reason: body.reason,
          actorId: body.actor_id,
        });
        return sendJson(res, 200, result);
      }

      if (method === "POST" && path === "/v1/studio/watch-time") {
        const body = await readJson(req);
        const entry = recordWatchTime(db, body);
        return sendJson(res, 201, { entry });
      }

      if (method === "POST" && path === "/v1/studio/payouts/batches") {
        const body = await readJson(req);
        const headerKey = req.headers["idempotency-key"];
        const idempotencyKey =
          typeof headerKey === "string" && headerKey.trim() ? headerKey.trim() : body.idempotency_key;
        const result = createCreatorPayoutBatch(db, {
          idempotencyKey,
          periodStart: body.period_start,
          periodEnd: body.period_end,
          tdsBps: body.tds_bps,
        });
        return sendJson(
          res,
          result.idempotentReplay ? 200 : 201,
          { idempotent_replay: result.idempotentReplay, batch: result.batch },
          result.idempotentReplay ? { "Idempotency-Replayed": "true" } : {},
        );
      }

      if (method === "GET" && path === "/v1/studio/payouts/batches") {
        return sendJson(res, 200, { batches: listCreatorPayoutBatches(db) });
      }

      const payoutGetMatch = /^\/v1\/studio\/payouts\/batches\/([^/]+)$/.exec(path);
      if (method === "GET" && payoutGetMatch) {
        const batch = getCreatorPayoutBatch(db, decodeURIComponent(payoutGetMatch[1]));
        if (!batch) return sendJson(res, 404, { error: "BATCH_NOT_FOUND", code: "BATCH_NOT_FOUND" });
        return sendJson(res, 200, { batch });
      }

      return sendJson(res, 404, { error: "NOT_FOUND", code: "NOT_FOUND", path });
    } catch (err) {
      return sendError(res, err);
    }
  });

  return {
    server,
    db,
    keySecret,
    close() {
      return new Promise((resolveClose) => {
        server.close(() => {
          try {
            db.close();
          } catch {
            // ignore
          }
          resolveClose();
        });
      });
    },
  };
}
