import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  assertValidFfmpegProfile,
  buildAdaptiveFfmpegArgs,
  validateFfmpegProfile,
} from "../src/ffmpeg-guard.mjs";
import { createTubePipelineServer } from "../src/server.mjs";
import { openStore } from "../src/store.mjs";
import {
  completeVodTranscode,
  createChannel,
  getSafeEmbedMetadata,
  getVodAsset,
  startVodTranscode,
  uploadVodAsset,
} from "../src/vod.mjs";

function makeTempDbPath() {
  const dir = mkdtempSync(join(tmpdir(), "quant-tube-test-"));
  return {
    dir,
    dbPath: join(dir, "tube-pipeline.sqlite"),
  };
}

async function startTestServer(dbPath) {
  const instance = createTubePipelineServer({
    dbPath,
    keySecret: "test-quant-tube-hmac-secret-0123456789abcdef",
  });
  await new Promise((resolve) => instance.server.listen(0, "127.0.0.1", resolve));
  const address = instance.server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return { ...instance, baseUrl };
}

async function api(baseUrl, method, path, body, headers = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  return { status: res.status, headers: res.headers, json };
}

test("SQLite WAL persistence across reopen and append-only immutability triggers", () => {
  const { dir, dbPath } = makeTempDbPath();
  try {
    let db = openStore(dbPath);
    const modeRow = db.prepare("PRAGMA journal_mode;").get();
    const syncRow = db.prepare("PRAGMA synchronous;").get();
    assert.equal(modeRow.journal_mode.toLowerCase(), "wal");
    assert.equal(syncRow.synchronous, 2); // FULL

    const channel = createChannel(db, {
      id: "ch_persist_1",
      handle: "quant.creators",
      owner_quant_id: "qid_creator_1",
      display_name: "Quant Creators",
    });
    const vod = uploadVodAsset(db, {
      id: "vod_persist_1",
      channel_id: channel.id,
      title: "WAL Persistence Demo",
      storage_key: "r2://quant-tube-raw/demo.mp4",
      duration_ms: 95_000,
    });
    assert.equal(vod.state, "UPLOADED");

    // Append-only trigger must block UPDATE/DELETE on vod_state_transitions
    assert.throws(
      () => db.prepare("UPDATE vod_state_transitions SET reason = 'tampered' WHERE vod_id = ?").run(vod.id),
      /append-only/,
    );
    assert.throws(
      () => db.prepare("DELETE FROM vod_state_transitions WHERE vod_id = ?").run(vod.id),
      /append-only/,
    );

    db.close();

    // Reopen from disk and confirm persistence
    db = openStore(dbPath);
    const reloaded = getVodAsset(db, vod.id);
    assert.equal(reloaded.id, "vod_persist_1");
    assert.equal(reloaded.title, "WAL Persistence Demo");
    assert.equal(reloaded.state, "UPLOADED");
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("LGPL-only FFmpeg guard allows permissive dynamic profiles and rejects GPL/nonfree/static flags", () => {
  const adaptive = buildAdaptiveFfmpegArgs({
    inputPath: "/tmp/in.mp4",
    outputDir: "/tmp/hls",
    videoCodec: "libopenh264",
    audioCodec: "aac",
    outputFormat: "hls",
  });
  assert.equal(adaptive.license_mode, "LGPL_DYNAMIC_ONLY");
  assert.equal(adaptive.video_codec, "libopenh264");
  assert.equal(adaptive.ladder.length, 6);

  const gplFlagCheck = validateFfmpegProfile({
    link_mode: "dynamic",
    configure_flags: ["--enable-shared", "--enable-gpl", "--enable-libx264"],
    video_codec: "libx264",
    audio_codec: "aac",
    cli_args: ["-i", "in.mp4", "-c:v", "libx264", "-vf", "yadif"],
  });
  assert.equal(gplFlagCheck.ok, false);
  assert.ok(gplFlagCheck.errors.some((e) => e.includes("--enable-gpl")));
  assert.ok(gplFlagCheck.errors.some((e) => e.includes("libx264")));
  assert.ok(gplFlagCheck.errors.some((e) => e.includes("yadif")));

  assert.throws(
    () =>
      assertValidFfmpegProfile({
        link_mode: "dynamic",
        configure_flags: ["--enable-shared", "--enable-gpl"],
        video_codec: "libx264",
        audio_codec: "aac",
      }),
    (err) => err.code === "FFMPEG_GPL_REJECTED" && err.status === 422,
  );

  assert.throws(
    () =>
      assertValidFfmpegProfile({
        link_mode: "static",
        configure_flags: ["--enable-static"],
        video_codec: "libvpx-vp9",
        audio_codec: "libopus",
      }),
    (err) => err.code === "FFMPEG_STATIC_LINK_REJECTED" && err.status === 422,
  );
});

test("VOD HLS/DASH state machine enforces transitions, GPL guard, moderation hold, and safe QuantChat/Quanty embeds", () => {
  const { dir, dbPath } = makeTempDbPath();
  try {
    const db = openStore(dbPath);
    const channel = createChannel(db, {
      id: "ch_vod_1",
      handle: "tech.quant",
      owner_quant_id: "qid_tech_1",
      display_name: "Tech Quant",
    });

    const vod = uploadVodAsset(db, {
      id: "vod_hls_1",
      channel_id: channel.id,
      title: "Zero-AGPL Streaming Architecture",
      visibility: "PUBLIC",
      storage_key: "r2://quant-tube-raw/stream-arch.mp4",
      duration_ms: 180_000,
    });
    assert.equal(vod.state, "UPLOADED");

    // Cannot skip TRANSCODING
    assert.throws(
      () => completeVodTranscode(db, vod.id, {}),
      (err) => err.code === "INVALID_STATE_TRANSITION" && err.status === 409,
    );

    // GPL transcode profile must be rejected cleanly and state stays UPLOADED
    assert.throws(
      () =>
        startVodTranscode(db, vod.id, {
          link_mode: "dynamic",
          configure_flags: ["--enable-shared", "--enable-gpl"],
          video_codec: "libx264",
          audio_codec: "aac",
        }),
      (err) => err.code === "FFMPEG_GPL_REJECTED",
    );
    assert.equal(getVodAsset(db, vod.id).state, "UPLOADED");

    // Embed fails closed before READY_PUBLISHED
    assert.throws(
      () => getSafeEmbedMetadata(db, vod.id, { consumer: "QuantChat" }),
      (err) => err.code === "EMBED_NOT_AVAILABLE" && err.status === 403,
    );

    // Valid LGPL profile transitions UPLOADED -> TRANSCODING -> READY_PUBLISHED
    const transcoding = startVodTranscode(db, vod.id, {
      link_mode: "dynamic",
      configure_flags: ["--enable-shared", "--enable-libopenh264"],
      video_codec: "libopenh264",
      audio_codec: "aac",
      output_format: "hls",
    });
    assert.equal(transcoding.state, "TRANSCODING");

    const published = completeVodTranscode(db, vod.id, { duration_ms: 185_000 });
    assert.equal(published.state, "READY_PUBLISHED");
    assert.match(published.hls_master_url, /\/vod\/vod_hls_1\/master\.m3u8$/);
    assert.match(published.dash_manifest_url, /\/vod\/vod_hls_1\/manifest\.mpd$/);
    assert.equal(published.renditions.length, 6);

    // Safe embed metadata for QuantChat & Quanty
    const chatEmbed = getSafeEmbedMetadata(db, vod.id, { consumer: "QuantChat" });
    assert.equal(chatEmbed.embed_contract, "quant.tube.embed.v1");
    assert.equal(chatEmbed.consumer, "QuantChat");
    assert.equal(chatEmbed.chat_card.card_type, "quanttube_inline_player");
    assert.equal(chatEmbed.sandbox_policy.allow_scripts, false);

    const quantyEmbed = getSafeEmbedMetadata(db, vod.id, { consumer: "Quanty" });
    assert.equal(quantyEmbed.consumer, "Quanty");
    assert.equal(quantyEmbed.citation_card.source_product, "QuanTube");
    assert.match(quantyEmbed.citation_card.citation_url, /tube\.quantrinity\.in\/watch\/vod_hls_1/);

    // Moderation hold path: UPLOADED -> TRANSCODING -> MODERATION_HOLD blocks embed
    const heldVod = uploadVodAsset(db, {
      id: "vod_hold_1",
      channel_id: channel.id,
      title: "Flagged Video",
      storage_key: "r2://quant-tube-raw/flagged.mp4",
    });
    startVodTranscode(db, heldVod.id, {
      link_mode: "dynamic",
      configure_flags: ["--enable-shared"],
      video_codec: "libvpx-vp9",
      audio_codec: "libopus",
    });
    const held = completeVodTranscode(db, heldVod.id, {
      moderation_hold: true,
      moderation_reason: "Copyright match escalation",
    });
    assert.equal(held.state, "MODERATION_HOLD");
    assert.throws(
      () => getSafeEmbedMetadata(db, heldVod.id, { consumer: "Quanty" }),
      (err) => err.code === "EMBED_NOT_AVAILABLE" && err.status === 403,
    );

    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("HTTP control plane: live stream key hashing, RTMP/WHIP hooks, kill-switch takedown, watch-time ledger & idempotent QuantPay payouts", async () => {
  const { dir, dbPath } = makeTempDbPath();
  const srv = await startTestServer(dbPath);
  try {
    // 1. Health check reports WAL + LGPL policy
    const health = await api(srv.baseUrl, "GET", "/healthz");
    assert.equal(health.status, 200);
    assert.equal(health.json.ok, true);
    assert.equal(health.json.sqlite_journal_mode, "wal");
    assert.equal(health.json.ffmpeg_policy, "LGPL_DYNAMIC_ONLY");

    // 2. Create channel + VOD via HTTP
    const chRes = await api(srv.baseUrl, "POST", "/v1/channels", {
      id: "ch_studio_1",
      handle: "studio.alpha",
      owner_quant_id: "qid_alpha",
      display_name: "Studio Alpha",
      rev_share_bps: 7000,
    });
    assert.equal(chRes.status, 201);

    const vodRes = await api(srv.baseUrl, "POST", "/v1/vod", {
      id: "vod_alpha_1",
      channel_id: "ch_studio_1",
      title: "Live Coding QuanTube",
      storage_key: "r2://quant-tube-raw/alpha-1.mp4",
      duration_ms: 120_000,
    });
    assert.equal(vodRes.status, 201);

    // Reject GPL FFmpeg flags over HTTP
    const badTranscode = await api(srv.baseUrl, "POST", "/v1/vod/vod_alpha_1/transcode", {
      link_mode: "dynamic",
      configure_flags: ["--enable-shared", "--enable-gpl"],
      video_codec: "libx264",
      audio_codec: "aac",
    });
    assert.equal(badTranscode.status, 422);
    assert.equal(badTranscode.json.code, "FFMPEG_GPL_REJECTED");

    // Approve LGPL transcode & publish
    const startRes = await api(srv.baseUrl, "POST", "/v1/vod/vod_alpha_1/transcode", {
      link_mode: "dynamic",
      configure_flags: ["--enable-shared", "--enable-libopenh264"],
      video_codec: "libopenh264",
      audio_codec: "aac",
    });
    assert.equal(startRes.status, 200);
    assert.equal(startRes.json.vod.state, "TRANSCODING");

    const doneRes = await api(srv.baseUrl, "POST", "/v1/vod/vod_alpha_1/complete", {
      duration_ms: 120_000,
    });
    assert.equal(doneRes.status, 200);
    assert.equal(doneRes.json.vod.state, "READY_PUBLISHED");

    // Verify safe embeds over HTTP for QuantChat & Quanty
    const chatEmbedRes = await api(srv.baseUrl, "GET", "/v1/embed/vod/vod_alpha_1?consumer=QuantChat");
    assert.equal(chatEmbedRes.status, 200);
    assert.equal(chatEmbedRes.json.embed.consumer, "QuantChat");

    const quantyEmbedRes = await api(srv.baseUrl, "GET", "/v1/embed/vod/vod_alpha_1?consumer=Quanty");
    assert.equal(quantyEmbedRes.status, 200);
    assert.equal(quantyEmbedRes.json.embed.consumer, "Quanty");

    // 3. Live stream key creation (hashed in DB, reveal-once in API)
    const liveCreate = await api(srv.baseUrl, "POST", "/v1/live/streams", {
      id: "live_alpha_1",
      channel_id: "ch_studio_1",
      title: "Alpha Keynote",
      ingest_protocol: "RTMP",
    });
    assert.equal(liveCreate.status, 201);
    const streamKey1 = liveCreate.json.stream_key;
    assert.ok(streamKey1.startsWith("qt_live_"));

    // Raw key must NEVER be stored in SQLite or returned by GET
    const rawRow = srv.db.prepare("SELECT stream_key_hash FROM live_streams WHERE id = ?").get("live_alpha_1");
    assert.notEqual(rawRow.stream_key_hash, streamKey1);
    assert.match(rawRow.stream_key_hash, /^[0-9a-f]{64}$/);
    const liveGet = await api(srv.baseUrl, "GET", "/v1/live/streams/live_alpha_1");
    assert.equal(liveGet.status, 200);
    assert.equal(liveGet.json.stream.stream_key, undefined);
    assert.equal(liveGet.json.stream.stream_key_hash, undefined);

    // Wrong key rejected on RTMP publish hook
    const badHook = await api(srv.baseUrl, "POST", "/v1/live/hooks/rtmp", {
      action: "publish",
      stream_id: "live_alpha_1",
      stream_key: "qt_live_forged_key",
    });
    assert.equal(badHook.status, 401);
    assert.equal(badHook.json.code, "INVALID_STREAM_KEY");

    // Valid key starts LIVE stream via RTMP hook
    const okHook = await api(srv.baseUrl, "POST", "/v1/live/hooks/rtmp", {
      action: "publish",
      stream_id: "live_alpha_1",
      stream_key: streamKey1,
    });
    assert.equal(okHook.status, 200);
    assert.equal(okHook.json.allowed, true);
    assert.equal(okHook.json.stream.status, "LIVE");

    // Rotate key invalidates streamKey1 and authorizes streamKey2 via WHIP hook
    const rotateRes = await api(srv.baseUrl, "POST", "/v1/live/streams/live_alpha_1/rotate-key", {
      actor_id: "qid_alpha",
    });
    assert.equal(rotateRes.status, 200);
    const streamKey2 = rotateRes.json.stream_key;
    assert.notEqual(streamKey2, streamKey1);
    assert.equal(rotateRes.json.stream.stream_key_version, 2);

    const oldKeyHook = await api(srv.baseUrl, "POST", "/v1/live/hooks/whip", {
      action: "publish",
      stream_id: "live_alpha_1",
      stream_key: streamKey1,
    });
    assert.equal(oldKeyHook.status, 401);

    // Instant kill-switch takedown
    const takedownRes = await api(srv.baseUrl, "POST", "/v1/live/streams/live_alpha_1/takedown", {
      reason: "Emergency T&S takedown",
      actor_id: "admin:l2_ts",
    });
    assert.equal(takedownRes.status, 200);
    assert.equal(takedownRes.json.stream.status, "TAKEDOWN");
    assert.equal(takedownRes.json.kill_switch.key_revoked, true);
    assert.equal(takedownRes.json.kill_switch.edge_purge_required, true);

    // Subsequent WHIP/RTMP reconnect with streamKey2 is immediately blocked (403)
    const postTakedownHook = await api(srv.baseUrl, "POST", "/v1/live/hooks/whip", {
      action: "publish",
      stream_id: "live_alpha_1",
      stream_key: streamKey2,
    });
    assert.equal(postTakedownHook.status, 403);
    assert.equal(postTakedownHook.json.code, "STREAM_TAKEDOWN_ACTIVE");

    // 4. Creator Studio watch-time ledger + idempotent QuantPay payout batch hook
    const wt1 = await api(srv.baseUrl, "POST", "/v1/studio/watch-time", {
      channel_id: "ch_studio_1",
      vod_id: "vod_alpha_1",
      viewer_hash: "vh_1",
      surface: "QuanTube",
      watch_seconds: 600,
      qualified_views: 1,
      gross_paise: 10_000,
    });
    assert.equal(wt1.status, 201);
    assert.equal(wt1.json.entry.creator_earning_paise, 7000);
    assert.equal(wt1.json.entry.platform_fee_paise, 3000);

    const wt2 = await api(srv.baseUrl, "POST", "/v1/studio/watch-time", {
      channel_id: "ch_studio_1",
      vod_id: "vod_alpha_1",
      viewer_hash: "vh_2",
      surface: "QuantChat",
      watch_seconds: 300,
      qualified_views: 1,
      gross_paise: 5000,
    });
    assert.equal(wt2.status, 201);
    assert.equal(wt2.json.entry.creator_earning_paise, 3500);
    assert.equal(wt2.json.entry.platform_fee_paise, 1500);

    const studioSummary = await api(srv.baseUrl, "GET", "/v1/studio/channels/ch_studio_1/summary");
    assert.equal(studioSummary.status, 200);
    assert.equal(studioSummary.json.summary.watch_time.total_watch_seconds, 900);
    assert.equal(studioSummary.json.summary.watch_time.total_gross_paise, 15_000);
    assert.equal(studioSummary.json.summary.watch_time.unsettled_creator_earning_paise, 10_500);

    // Create payout batch with Idempotency-Key
    const payoutParams = {
      period_start: "2026-01-01T00:00:00.000Z",
      period_end: "2030-01-01T00:00:00.000Z",
      tds_bps: 1000,
    };
    const batch1 = await api(srv.baseUrl, "POST", "/v1/studio/payouts/batches", payoutParams, {
      "Idempotency-Key": "qtb-payout-2026-12-10-001",
    });
    assert.equal(batch1.status, 201);
    assert.equal(batch1.json.idempotent_replay, false);
    assert.equal(batch1.json.batch.total_watch_seconds, 900);
    assert.equal(batch1.json.batch.total_gross_paise, 15_000);
    assert.equal(batch1.json.batch.total_creator_payout_paise, 10_500);
    assert.equal(batch1.json.batch.total_tds_paise, 1050);
    assert.equal(batch1.json.batch.total_net_paise, 9450);
    assert.equal(batch1.json.batch.payload.quantpay_contract, "quant.pay.payout.batch.v1");
    assert.equal(batch1.json.batch.payload.requires_dual_approval, true);

    // Replay same Idempotency-Key & params -> 200 idempotent_replay: true, exact same batch
    const batchReplay = await api(srv.baseUrl, "POST", "/v1/studio/payouts/batches", payoutParams, {
      "Idempotency-Key": "qtb-payout-2026-12-10-001",
    });
    assert.equal(batchReplay.status, 200);
    assert.equal(batchReplay.json.idempotent_replay, true);
    assert.equal(batchReplay.json.batch.id, batch1.json.batch.id);
    assert.equal(batchReplay.json.batch.payload_sha256, batch1.json.batch.payload_sha256);

    // Reuse same Idempotency-Key with different TDS -> 409 IDEMPOTENCY_CONFLICT
    const batchConflict = await api(
      srv.baseUrl,
      "POST",
      "/v1/studio/payouts/batches",
      { ...payoutParams, tds_bps: 2000 },
      { "Idempotency-Key": "qtb-payout-2026-12-10-001" },
    );
    assert.equal(batchConflict.status, 409);
    assert.equal(batchConflict.json.code, "IDEMPOTENCY_CONFLICT");

    // New Idempotency-Key finds 0 unsettled entries (no double settlement)
    const batch2 = await api(srv.baseUrl, "POST", "/v1/studio/payouts/batches", payoutParams, {
      "Idempotency-Key": "qtb-payout-2026-12-10-002",
    });
    assert.equal(batch2.status, 201);
    assert.equal(batch2.json.batch.item_count, 0);
    assert.equal(batch2.json.batch.total_net_paise, 0);

    // Summary now shows 0 unsettled earnings
    const postPayoutSummary = await api(srv.baseUrl, "GET", "/v1/studio/channels/ch_studio_1/summary");
    assert.equal(postPayoutSummary.json.summary.watch_time.unsettled_creator_earning_paise, 0);

    // 5. Read-only list endpoints used by QuanTube Web UI (never leak stream_key_hash)
    const listChannelsRes = await api(srv.baseUrl, "GET", "/v1/channels");
    assert.equal(listChannelsRes.status, 200);
    assert.equal(listChannelsRes.json.channels.length, 1);
    assert.equal(listChannelsRes.json.channels[0].id, "ch_studio_1");

    const listVodRes = await api(srv.baseUrl, "GET", "/v1/vod?channel_id=ch_studio_1");
    assert.equal(listVodRes.status, 200);
    assert.equal(listVodRes.json.vods.length, 1);
    assert.equal(listVodRes.json.vods[0].state, "READY_PUBLISHED");

    const listLiveRes = await api(srv.baseUrl, "GET", "/v1/live/streams?channel_id=ch_studio_1");
    assert.equal(listLiveRes.status, 200);
    assert.equal(listLiveRes.json.streams.length, 1);
    assert.equal(listLiveRes.json.streams[0].status, "TAKEDOWN");
    assert.equal(listLiveRes.json.streams[0].stream_key_hash, undefined);
    assert.equal(listLiveRes.json.streams[0].stream_key, undefined);
  } finally {
    await srv.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("QuanTube Web UI static serving, hardened security headers, ADR-020 isolation & zero-emoji hygiene", async () => {
  const { dir, dbPath } = makeTempDbPath();
  const srv = await startTestServer(dbPath);
  try {
    const assertSecurityHeaders = (headers) => {
      assert.equal(headers.get("x-content-type-options"), "nosniff");
      assert.equal(headers.get("x-frame-options"), "DENY");
      assert.equal(headers.get("referrer-policy"), "no-referrer");
      assert.equal(headers.get("cross-origin-opener-policy"), "same-origin");
      assert.equal(headers.get("cross-origin-resource-policy"), "same-origin");
      assert.equal(headers.get("x-quanttube-ffmpeg-mode"), "LGPL_DYNAMIC_ONLY");
      assert.ok(headers.get("permissions-policy")?.includes("camera=()"));
      const csp = headers.get("content-security-policy") || "";
      assert.ok(csp.includes("default-src 'self'"));
      assert.ok(csp.includes("script-src 'self'"));
      assert.ok(csp.includes("style-src 'self'"));
      assert.ok(csp.includes("frame-ancestors 'none'"));
      assert.ok(csp.includes("object-src 'none'"));
      assert.ok(!csp.includes("unsafe-inline"));
    };

    // 1. HTML entry & SPA routes
    for (const route of ["/", "/index.html", "/live", "/studio", "/watch/vod_demo_1"]) {
      const res = await fetch(`${srv.baseUrl}${route}`);
      assert.equal(res.status, 200, `Expected 200 for ${route}`);
      assert.equal(res.headers.get("content-type"), "text/html; charset=utf-8");
      assertSecurityHeaders(res.headers);
      const html = await res.text();
      assert.ok(html.includes("QuanTube"));
      assert.ok(html.includes('src="/app.mjs"'));
      assert.ok(html.includes('href="/styles.css"'));
      assert.ok(html.includes("reveal-once-box"));
      assert.ok(html.includes("studio-payout-tbody"));
      assert.ok(html.includes("cmdk-modal"));
      assert.ok(html.includes("switcher-popover"));
    }

    // HEAD /
    const headRes = await fetch(`${srv.baseUrl}/`, { method: "HEAD" });
    assert.equal(headRes.status, 200);
    assertSecurityHeaders(headRes.headers);
    assert.equal(await headRes.text(), "");

    // 2. CSS, JS, SVG assets
    const cssRes = await fetch(`${srv.baseUrl}/styles.css`);
    assert.equal(cssRes.status, 200);
    assert.equal(cssRes.headers.get("content-type"), "text/css; charset=utf-8");
    assertSecurityHeaders(cssRes.headers);
    const cssText = await cssRes.text();
    assert.ok(cssText.includes("#0f0f0f"));
    assert.ok(cssText.includes("tabular-nums"));
    assert.ok(cssText.includes("@media (max-width: 768px)"));

    const jsRes = await fetch(`${srv.baseUrl}/app.mjs`);
    assert.equal(jsRes.status, 200);
    assert.equal(jsRes.headers.get("content-type"), "application/javascript; charset=utf-8");
    assertSecurityHeaders(jsRes.headers);
    const jsText = await jsRes.text();
    assert.ok(jsText.includes("/v1/studio/payouts/batches"));
    assert.ok(jsText.includes("/v1/ffmpeg/validate"));

    const svgRes = await fetch(`${srv.baseUrl}/favicon.svg`);
    assert.equal(svgRes.status, 200);
    assert.equal(svgRes.headers.get("content-type"), "image/svg+xml; charset=utf-8");
    assertSecurityHeaders(svgRes.headers);

    // 3. ADR-020 consumer host isolation & path traversal fail-closed (404)
    for (const blockedPath of ["/admin", "/admin/users", "/ops", "/ops/keys", "/v1/admin/actions", "/../package.json", "/%2e%2e/package.json"]) {
      const blocked = await fetch(`${srv.baseUrl}${blockedPath}`);
      assert.equal(blocked.status, 404, `Expected 404 for ${blockedPath}`);
      assertSecurityHeaders(blocked.headers);
    }

    // 4. UI hygiene: zero emojis, zero banned upstream trademarks, zero QuantAdmin in consumer UI
    const webDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../apps/web");
    const emojiRe = /\p{Extended_Pictographic}/u;
    const bannedUiTerms = /(peertube|livepeer|pixelfed|grafana|searxng|quantadmin)/i;
    for (const file of ["index.html", "styles.css", "app.mjs", "favicon.svg"]) {
      const content = readFileSync(join(webDir, file), "utf8");
      assert.equal(emojiRe.test(content), false, `Emoji found in apps/web/${file}`);
      assert.equal(bannedUiTerms.test(content), false, `Banned term found in apps/web/${file}`);
    }
  } finally {
    await srv.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
