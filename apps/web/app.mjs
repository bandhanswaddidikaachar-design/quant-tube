/**
 * QuanTube Cinema & Creator Studio Web Client (Zero-dependency ESM)
 * Integrates directly with tube-pipeline HTTP APIs.
 */

const CONSUMER_ECOSYSTEM_APPS = [
  { id: "mail", name: "QuantMail", href: "https://mail.quantrinity.in", icon: "mail" },
  { id: "zing", name: "QuantZing", href: "https://zing.quantrinity.in", icon: "wave" },
  { id: "y", name: "Quanty", href: "https://y.quantrinity.in", icon: "spark" },
  { id: "chat", name: "QuantChat", href: "https://chat.quantrinity.in", icon: "chat" },
  { id: "git", name: "QuantGit", href: "https://git.quantrinity.in", icon: "code" },
  { id: "pay", name: "QuantPay", href: "https://pay.quantrinity.in", icon: "wallet" },
  { id: "drive", name: "QuantDrive", href: "https://drive.quantrinity.in", icon: "folder" },
  { id: "gram", name: "QuantGram", href: "https://gram.quantrinity.in", icon: "camera" },
  { id: "max", name: "QuantMax", href: "https://max.quantrinity.in", icon: "gamepad" },
];

const DEFAULT_LADDER = [
  { label: "Auto", width: 1920, height: 1080, video_bitrate_kbps: 4500, audio_bitrate_kbps: 128, auto: true },
  { label: "1080p", width: 1920, height: 1080, video_bitrate_kbps: 4500, audio_bitrate_kbps: 128 },
  { label: "720p", width: 1280, height: 720, video_bitrate_kbps: 2400, audio_bitrate_kbps: 128 },
  { label: "480p", width: 854, height: 480, video_bitrate_kbps: 1100, audio_bitrate_kbps: 96 },
  { label: "360p", width: 640, height: 360, video_bitrate_kbps: 650, audio_bitrate_kbps: 96 },
  { label: "240p", width: 426, height: 240, video_bitrate_kbps: 350, audio_bitrate_kbps: 64 },
  { label: "144p", width: 256, height: 144, video_bitrate_kbps: 160, audio_bitrate_kbps: 48 },
  { label: "Audio Only", width: 0, height: 0, video_bitrate_kbps: 0, audio_bitrate_kbps: 64 },
];

const FFMPEG_PRESETS = {
  "lgpl-openh264": {
    link_mode: "dynamic",
    configure_flags: ["--enable-shared", "--enable-libopenh264"],
    video_codec: "libopenh264",
    audio_codec: "aac",
    output_format: "hls",
    cli_args: ["-y", "-i", "master.mp4", "-c:v", "libopenh264", "-c:a", "aac", "-movflags", "+faststart", "-f", "hls"],
  },
  "lgpl-vp9": {
    link_mode: "dynamic",
    configure_flags: ["--enable-shared", "--enable-libvpx", "--enable-libopus"],
    video_codec: "libvpx-vp9",
    audio_codec: "libopus",
    output_format: "dash",
    cli_args: ["-y", "-i", "master.mp4", "-c:v", "libvpx-vp9", "-c:a", "libopus", "-f", "dash"],
  },
  "gpl-libx264": {
    link_mode: "dynamic",
    configure_flags: ["--enable-shared", "--enable-gpl", "--enable-libx264"],
    video_codec: "libx264",
    audio_codec: "aac",
    output_format: "hls",
    cli_args: ["-i", "master.mp4", "-c:v", "libx264", "-vf", "yadif"],
  },
  "static-build": {
    link_mode: "static",
    configure_flags: ["--enable-static", "--disable-shared"],
    video_codec: "libvpx-vp9",
    audio_codec: "libopus",
    output_format: "hls",
  },
};

const ICON_PATHS = {
  play: ["M8 5.5v13l11-6.5-11-6.5z"],
  pause: ["M7 5h4v14H7z", "M13 5h4v14h-4z"],
  volume: ["M11 5L6 9H2v6h4l5 4V5z", "M15.54 8.46a5 5 0 0 1 0 7.07", "M19.07 4.93a10 10 0 0 1 0 14.14"],
  mute: ["M11 5L6 9H2v6h4l5 4V5z", "M22 9l-6 6", "M16 9l6 6"],
  captions: ["M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z", "M10 10a2.5 2.5 0 0 0-2.5 2.5v0A2.5 2.5 0 0 0 10 15", "M16.5 10a2.5 2.5 0 0 0-2.5 2.5v0a2.5 2.5 0 0 0 2.5 2.5"],
  sliders: ["M4 21v-7", "M4 10V3", "M12 21v-9", "M12 8V3", "M20 21v-5", "M20 12V3", "M1 14h6", "M9 8h6", "M17 16h6"],
  expand: ["M15 3h6v6", "M9 21H3v-6", "M21 3l-7 7", "M3 21l7-7"],
  shield: ["M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"],
  mail: ["M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M22 6l-10 7L2 6"],
  wave: ["M2 12h4l3-7 4 14 3-7h6"],
  spark: ["M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9L12 3z"],
  chat: ["M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"],
  code: ["M16 18l6-6-6-6", "M8 6l-6 6 6 6"],
  wallet: ["M3 7h18v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z", "M16 13h5v2h-5z", "M3 7V5a2 2 0 0 1 2-2h12"],
  folder: ["M3 6a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6z"],
  camera: ["M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z", "M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"],
  gamepad: ["M6 12h4", "M8 10v4", "M15 13h.01", "M18 11h.01", "M4 8h16a2 2 0 0 1 2 2v6a3 3 0 0 1-3 3h-2l-2-2H9l-2 2H5a3 3 0 0 1-3-3v-6a2 2 0 0 1 2-2z"],
};

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatPaise(paise) {
  const safe = Number.isFinite(Number(paise)) ? Number(paise) : 0;
  return inrFormatter.format(safe / 100);
}

function formatDuration(ms) {
  const totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function formatWatchSeconds(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === "class") {
      node.className = v;
    } else if (k === "text") {
      node.textContent = String(v);
    } else if (k.startsWith("data-")) {
      node.setAttribute(k, String(v));
    } else if (k in node && k !== "list" && k !== "type") {
      node[k] = v;
    } else {
      node.setAttribute(k, v === true ? "" : String(v));
    }
  }
  const arr = Array.isArray(children) ? children : [children];
  for (const child of arr) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === "string" || typeof child === "number") {
      node.appendChild(document.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }
  return node;
}

function svgIcon(name, size = 16) {
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.75");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("qt-icon");
  const paths = ICON_PATHS[name] || ICON_PATHS.play;
  for (const d of paths) {
    const p = document.createElementNS(svgNS, "path");
    p.setAttribute("d", d);
    svg.appendChild(p);
  }
  return svg;
}

const state = {
  view: "home",
  homeFilter: "all",
  liveFilter: "all",
  homeSideTab: "queue",
  dataSaver: true,
  orgId: "personal",
  health: null,
  channels: [],
  activeChannelId: "",
  vods: [],
  streams: [],
  studioSummary: null,
  payoutBatches: [],
  stageItem: null, // { kind: 'vod' | 'live', id: string }
  player: {
    playing: true,
    muted: false,
    captions: true,
    engine: "hls.js",
    quality: "Auto",
    qualityMenuOpen: false,
  },
  revealOnceKey: null, // { streamId, title, key, rtmpUrl, whipUrl, protocol }
  sessionStreamKeys: new Map(), // streamId -> last revealed plaintext key in memory
  chatMessages: [
    { author: "quant.dev", text: "LL-HLS segment latency holding steady around 2.8s on edge." },
    { author: "media.ops", text: "LGPL dynamic libopenh264 ladder verified across 144p-1080p." },
  ],
  cmdk: {
    open: false,
    scope: "all",
    query: "",
    selectedIndex: 0,
    lastFocus: null,
  },
  embedInspect: {
    vodId: "",
    consumer: "QuantChat",
  },
};

function showToast(message, isError = false) {
  const region = document.getElementById("toast-region");
  if (!region) return;
  const toast = el("div", {
    class: `qt-toast${isError ? " is-error" : ""}`,
    text: message,
  });
  region.appendChild(toast);
  window.setTimeout(() => {
    toast.remove();
  }, 4200);
}

async function apiRequest(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  let body;
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(options.body);
  }
  const res = await fetch(path, {
    method: options.method || "GET",
    headers,
    body,
  });
  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { message: text };
  }
  if (!res.ok) {
    const err = new Error(json.message || json.code || `HTTP ${res.status}`);
    err.status = res.status;
    err.code = json.code || "HTTP_ERROR";
    err.payload = json;
    throw err;
  }
  return { status: res.status, headers: res.headers, json };
}

async function loadAllData() {
  const [healthRes, chRes, vodRes, liveRes, batchRes] = await Promise.all([
    apiRequest("/healthz"),
    apiRequest("/v1/channels"),
    apiRequest("/v1/vod"),
    apiRequest("/v1/live/streams"),
    apiRequest("/v1/studio/payouts/batches"),
  ]);

  state.health = healthRes.json;
  state.channels = chRes.json.channels || [];
  state.vods = vodRes.json.vods || [];
  state.streams = liveRes.json.streams || [];
  state.payoutBatches = batchRes.json.batches || [];

  if (!state.activeChannelId || !state.channels.some((c) => c.id === state.activeChannelId)) {
    state.activeChannelId = state.channels[0]?.id || "";
  }

  if (state.activeChannelId) {
    try {
      const sumRes = await apiRequest(`/v1/studio/channels/${encodeURIComponent(state.activeChannelId)}/summary`);
      state.studioSummary = sumRes.json.summary;
    } catch {
      state.studioSummary = null;
    }
  } else {
    state.studioSummary = null;
  }

  ensureStageSelection();
  renderAll();
}

function ensureStageSelection() {
  if (state.stageItem) {
    if (state.stageItem.kind === "vod" && state.vods.some((v) => v.id === state.stageItem.id)) return;
    if (state.stageItem.kind === "live" && state.streams.some((s) => s.id === state.stageItem.id)) return;
  }
  const activeLive = state.streams.find((s) => s.status === "LIVE");
  const publishedVod = state.vods.find((v) => v.state === "READY_PUBLISHED");
  const anyVod = state.vods[0];
  const anyLive = state.streams[0];
  if (activeLive && state.view === "live") {
    state.stageItem = { kind: "live", id: activeLive.id };
  } else if (publishedVod) {
    state.stageItem = { kind: "vod", id: publishedVod.id };
  } else if (activeLive) {
    state.stageItem = { kind: "live", id: activeLive.id };
  } else if (anyVod) {
    state.stageItem = { kind: "vod", id: anyVod.id };
  } else if (anyLive) {
    state.stageItem = { kind: "live", id: anyLive.id };
  } else {
    state.stageItem = null;
  }
}

function getStageEntity() {
  if (!state.stageItem) return null;
  if (state.stageItem.kind === "live") {
    const stream = state.streams.find((s) => s.id === state.stageItem.id);
    return stream ? { kind: "live", item: stream } : null;
  }
  const vod = state.vods.find((v) => v.id === state.stageItem.id);
  return vod ? { kind: "vod", item: vod } : null;
}

function setView(viewName, pushHistory = true) {
  state.view = ["home", "live", "studio"].includes(viewName) ? viewName : "home";
  for (const sec of document.querySelectorAll(".qt-view")) {
    sec.classList.toggle("is-active", sec.id === `view-${state.view}`);
  }
  for (const btn of document.querySelectorAll("[data-nav-view]")) {
    btn.classList.toggle("is-active", btn.getAttribute("data-nav-view") === state.view);
  }
  if (state.view === "live") {
    const liveStream = state.streams.find((s) => s.status === "LIVE") || state.streams[0];
    if (liveStream) state.stageItem = { kind: "live", id: liveStream.id };
  }
  if (pushHistory) {
    const nextPath = state.view === "home" ? "/" : `/${state.view}`;
    if (window.location.pathname !== nextPath) {
      window.history.pushState({ view: state.view }, "", nextPath);
    }
  }
  renderAll();
}

function renderHeaderAndRail() {
  const walLabel = document.getElementById("health-wal-label");
  const lgplLabel = document.getElementById("lgpl-header-label");
  if (state.health) {
    if (walLabel) {
      walLabel.textContent = `SQLite ${String(state.health.sqlite_journal_mode || "wal").toUpperCase()} • Online`;
    }
    if (lgplLabel) {
      lgplLabel.textContent = state.health.ffmpeg_policy === "LGPL_DYNAMIC_ONLY" ? "LGPL Dynamic" : "Check Policy";
    }
  }

  const liveCount = state.streams.filter((s) => s.status === "LIVE").length;
  const liveBadge = document.getElementById("nav-live-count");
  if (liveBadge) liveBadge.textContent = String(liveCount);

  const activeCh = state.channels.find((c) => c.id === state.activeChannelId);
  const avatarText = activeCh ? activeCh.display_name.slice(0, 2).toUpperCase() : "QT";
  const userLabel = activeCh ? activeCh.display_name : "Quant Creator";
  const orgLabel = state.orgId === "personal" ? "Personal" : "Quantrinity Studio Org";

  const avatarEl = document.getElementById("switcher-avatar");
  const nameEl = document.getElementById("switcher-user-label");
  const orgEl = document.getElementById("switcher-org-label");
  const popAvatar = document.getElementById("switcher-pop-avatar");
  const popName = document.getElementById("switcher-pop-name");
  const popHandle = document.getElementById("switcher-pop-handle");

  if (avatarEl) avatarEl.textContent = avatarText;
  if (nameEl) nameEl.textContent = userLabel;
  if (orgEl) orgEl.textContent = orgLabel;
  if (popAvatar) popAvatar.textContent = avatarText;
  if (popName) popName.textContent = userLabel;
  if (popHandle) popHandle.textContent = activeCh ? `@${activeCh.handle} (${activeCh.owner_quant_id})` : "@creator@quantmail.in";

  const railChannels = document.getElementById("rail-channels");
  if (railChannels) {
    railChannels.replaceChildren();
    if (state.channels.length === 0) {
      railChannels.appendChild(el("div", { class: "qt-muted", text: "No channels yet" }));
    } else {
      for (const ch of state.channels) {
        const active = ch.id === state.activeChannelId;
        const btn = el(
          "button",
          {
            type: "button",
            class: `qt-rail-channel-btn${active ? " is-active" : ""}`,
          },
          [
            el("span", { class: "qt-rail-ch-dot", text: ch.display_name.slice(0, 2).toUpperCase() }),
            el("span", { class: "qt-rail-ch-info" }, [
              el("span", { class: "qt-rail-ch-name", text: ch.display_name }),
              el("span", { class: "qt-rail-ch-handle qt-mono", text: `@${ch.handle}` }),
            ]),
          ],
        );
        btn.addEventListener("click", () => selectChannel(ch.id));
        railChannels.appendChild(btn);
      }
    }
  }
}

async function selectChannel(channelId) {
  state.activeChannelId = channelId;
  try {
    const res = await apiRequest(`/v1/studio/channels/${encodeURIComponent(channelId)}/summary`);
    state.studioSummary = res.json.summary;
  } catch {
    state.studioSummary = null;
  }
  renderAll();
}

function renderCinemaStage(rootId, metaId, preferredKind) {
  const root = document.getElementById(rootId);
  const metaRoot = document.getElementById(metaId);
  if (!root || !metaRoot) return;

  let entity = getStageEntity();
  if (preferredKind === "live" && (!entity || entity.kind !== "live")) {
    const s = state.streams.find((x) => x.status === "LIVE") || state.streams[0];
    if (s) entity = { kind: "live", item: s };
  }

  root.replaceChildren();
  metaRoot.replaceChildren();

  if (!entity) {
    root.classList.remove("is-live");
    root.appendChild(el("div", { class: "qt-stage-backdrop" }));
    root.appendChild(el("div", { class: "qt-stage-grid-fx" }));
    root.appendChild(
      el("div", { class: "qt-stage-center" }, [
        el("h2", { class: "qt-stage-title", text: "QuanTube 16:9 Cinema Stage" }),
        el("p", {
          class: "qt-stage-subtitle",
          text: "No VOD or live broadcast loaded yet. Seed a demo workspace or upload your first asset in Creator Studio.",
        }),
      ]),
    );
    metaRoot.appendChild(
      el("div", { class: "qt-stage-meta-left" }, [
        el("h3", { class: "qt-stage-meta-title", text: "Ready for HLS / DASH & LL-HLS Ingest" }),
        el("div", { class: "qt-stage-meta-sub", text: "Create a channel or seed the workspace to preview adaptive playback." }),
      ]),
    );
    const seedBtn = el("button", { type: "button", class: "qt-btn qt-btn-primary qt-btn-compact", text: "Seed Demo Workspace" });
    seedBtn.addEventListener("click", seedDemoWorkspace);
    metaRoot.appendChild(el("div", { class: "qt-stage-meta-actions" }, [seedBtn]));
    return;
  }

  const isLive = entity.kind === "live";
  const item = entity.item;
  const isTakedown = isLive && item.status === "TAKEDOWN";
  const isLiveNow = isLive && item.status === "LIVE";
  root.classList.toggle("is-live", isLiveNow);

  const ladder = state.dataSaver
    ? DEFAULT_LADDER.filter((r) => r.auto || r.height <= 1080)
    : DEFAULT_LADDER;

  const badgeClass = isTakedown
    ? "qt-live-badge is-takedown"
    : isLiveNow
      ? "qt-live-badge"
      : "qt-live-badge is-vod";
  const badgeText = isTakedown
    ? "TAKEDOWN ACTIVE"
    : isLiveNow
      ? `LIVE • ${item.ingest_protocol} -> LL-HLS`
      : isLive
        ? `ROOM ${item.status}`
        : `VOD • ${item.state}`;

  const topLeft = el("div", { class: "qt-stage-badges" }, [
    el("span", { class: badgeClass }, [
      isLiveNow ? el("span", { class: "qt-live-pulse", "aria-hidden": "true" }) : null,
      badgeText,
    ]),
    el("span", {
      class: "qt-stage-telemetry qt-tabular",
      text: `${state.player.engine} • ${state.player.quality}${state.dataSaver ? " • Cap<=1080p" : ""}`,
    }),
  ]);

  const topRight = el("span", {
    class: "qt-stage-telemetry qt-tabular",
    text: isLive
      ? `Key v${item.stream_key_version} • ${item.stream_key_prefix}...`
      : `${item.visibility} • ${item.age_rating}`,
  });

  const playHero = el(
    "button",
    {
      type: "button",
      class: "qt-stage-play-hero",
      "aria-label": state.player.playing ? "Pause Playback" : "Resume Playback",
    },
    [svgIcon(state.player.playing ? "pause" : "play", 24)],
  );
  playHero.addEventListener("click", () => {
    state.player.playing = !state.player.playing;
    renderCinemaStage(rootId, metaId, preferredKind);
  });

  const centerSub = isTakedown
    ? `Blocked at edge: ${item.takedown_reason || "Emergency Trust & Safety takedown"}`
    : isLive
      ? `${item.ll_hls_playback_url}`
      : `${item.hls_master_url || item.storage_key}`;

  const captionsBox = state.player.captions
    ? el("div", { class: "qt-captions-box", role: "status" }, [
        isTakedown
          ? "[Stream terminated by QuanTube 0ms emergency kill-switch]"
          : isLiveNow
            ? "[CC] QuantTube LL-HLS edge relay active (libopenh264 / aac • LGPL dynamic)"
            : `[CC] ${item.title} — adaptive CMAF renditions ready for QuantChat & Quanty`,
      ])
    : null;

  // Controls
  const playBtn = el(
    "button",
    { type: "button", class: "qt-player-btn", "aria-label": state.player.playing ? "Pause" : "Play" },
    [svgIcon(state.player.playing ? "pause" : "play", 15)],
  );
  playBtn.addEventListener("click", () => {
    state.player.playing = !state.player.playing;
    renderCinemaStage(rootId, metaId, preferredKind);
  });

  const muteBtn = el(
    "button",
    { type: "button", class: "qt-player-btn", "aria-label": state.player.muted ? "Unmute" : "Mute" },
    [svgIcon(state.player.muted ? "mute" : "volume", 15)],
  );
  muteBtn.addEventListener("click", () => {
    state.player.muted = !state.player.muted;
    renderCinemaStage(rootId, metaId, preferredKind);
  });

  const timecode = el("span", {
    class: "qt-timecode qt-tabular",
    text: isLiveNow
      ? "LIVE DVR 00:04"
      : `01:12 / ${formatDuration(item.duration_ms || 180000)}`,
  });

  const ccBtn = el(
    "button",
    {
      type: `button`,
      class: `qt-player-btn${state.player.captions ? " is-on" : ""}`,
      "aria-pressed": state.player.captions ? "true" : "false",
      "aria-label": "Toggle Captions",
    },
    [svgIcon("captions", 15), el("span", { text: "CC" })],
  );
  ccBtn.addEventListener("click", () => {
    state.player.captions = !state.player.captions;
    renderCinemaStage(rootId, metaId, preferredKind);
  });

  const qualityBtn = el(
    "button",
    {
      type: "button",
      class: `qt-player-btn${state.player.qualityMenuOpen ? " is-on" : ""}`,
      "aria-expanded": state.player.qualityMenuOpen ? "true" : "false",
      "aria-label": "Adaptive HLS/DASH Quality",
    },
    [svgIcon("sliders", 15), el("span", { class: "qt-tabular", text: state.player.quality })],
  );
  qualityBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    state.player.qualityMenuOpen = !state.player.qualityMenuOpen;
    renderCinemaStage(rootId, metaId, preferredKind);
  });

  const qualityMenu = el("div", {
    class: `qt-quality-menu${state.player.qualityMenuOpen ? "" : " is-hidden"}`,
    role: "menu",
  });
  const engineSwitch = el("div", { class: "qt-engine-switch" }, [
    el("button", {
      type: "button",
      class: `qt-engine-btn${state.player.engine === "hls.js" ? " is-active" : ""}`,
      text: "HLS",
    }),
    el("button", {
      type: "button",
      class: `qt-engine-btn${state.player.engine === "shaka-player" ? " is-active" : ""}`,
      text: "DASH",
    }),
  ]);
  engineSwitch.children[0].addEventListener("click", (e) => {
    e.stopPropagation();
    state.player.engine = "hls.js";
    renderCinemaStage(rootId, metaId, preferredKind);
  });
  engineSwitch.children[1].addEventListener("click", (e) => {
    e.stopPropagation();
    state.player.engine = "shaka-player";
    renderCinemaStage(rootId, metaId, preferredKind);
  });
  qualityMenu.appendChild(
    el("div", { class: "qt-quality-head" }, [el("span", { text: "Quality Ladder" }), engineSwitch]),
  );
  for (const r of ladder) {
    const opt = el(
      "button",
      {
        type: "button",
        class: `qt-quality-opt${state.player.quality === r.label ? " is-active" : ""}`,
        role: "menuitem",
      },
      [
        el("span", { text: r.label }),
        el("span", {
          class: "qt-tabular qt-muted",
          text: r.auto ? "ABR" : r.video_bitrate_kbps > 0 ? `${r.video_bitrate_kbps} kbps` : `${r.audio_bitrate_kbps} kbps`,
        }),
      ],
    );
    opt.addEventListener("click", (e) => {
      e.stopPropagation();
      state.player.quality = r.label;
      state.player.qualityMenuOpen = false;
      renderCinemaStage(rootId, metaId, preferredKind);
    });
    qualityMenu.appendChild(opt);
  }

  const qualityWrap = el("div", { class: "qt-quality-wrap" }, [qualityBtn, qualityMenu]);

  const fsBtn = el(
    "button",
    { type: "button", class: "qt-player-btn", "aria-label": "Toggle Fullscreen" },
    [svgIcon("expand", 15)],
  );
  fsBtn.addEventListener("click", () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (root.requestFullscreen) {
      root.requestFullscreen().catch(() => {});
    }
  });

  root.appendChild(el("div", { class: "qt-stage-backdrop" }));
  root.appendChild(el("div", { class: "qt-stage-grid-fx" }));
  root.appendChild(el("div", { class: "qt-stage-top" }, [topLeft, topRight]));
  root.appendChild(
    el("div", { class: "qt-stage-center" }, [
      playHero,
      el("h2", { class: "qt-stage-title", text: item.title }),
      el("p", { class: "qt-stage-subtitle qt-mono", text: centerSub }),
    ]),
  );
  if (captionsBox) root.appendChild(captionsBox);
  root.appendChild(
    el("div", { class: "qt-stage-controls" }, [
      el("div", { class: "qt-scrubber" }, [
        el("div", {
          class: `qt-scrubber-fill${isLiveNow ? " w-live" : state.player.playing ? "" : " w-paused"}`,
        }),
      ]),
      el("div", { class: "qt-controls-row" }, [
        el("div", { class: "qt-controls-left" }, [playBtn, muteBtn, timecode]),
        el("div", { class: "qt-controls-right" }, [ccBtn, qualityWrap, fsBtn]),
      ]),
    ]),
  );

  // Meta Card below Stage
  const channelName = item.channel_display_name || item.channel_id;
  const metaLeft = el("div", { class: "qt-stage-meta-left" }, [
    el("h3", { class: "qt-stage-meta-title", text: item.title }),
    el("div", { class: "qt-stage-meta-sub" }, [
      el("span", { class: "qt-badge qt-badge-neutral", text: channelName }),
      el("span", { class: "qt-badge qt-badge-green", text: "LGPL_DYNAMIC_ONLY" }),
      el("span", {
        class: "qt-mono",
        text: isLive ? `${item.ingest_protocol} • ${item.status}` : `${item.state} • ${item.renditions?.length || 0} renditions`,
      }),
    ]),
  ]);

  const actions = [];
  if (!isTakedown && (isLive || item.state !== "MODERATION_HOLD")) {
    const logWtBtn = el("button", {
      type: "button",
      class: "qt-btn qt-btn-secondary qt-btn-compact",
      text: "+60s Watch-Time",
    });
    logWtBtn.addEventListener("click", async () => {
      try {
        await apiRequest("/v1/studio/watch-time", {
          method: "POST",
          body: {
            channel_id: item.channel_id,
            ...(isLive ? { stream_id: item.id } : { vod_id: item.id }),
            viewer_hash: `viewer_${Date.now()}`,
            surface: "QuanTube",
            watch_seconds: 60,
            qualified_views: 1,
            gross_paise: 1500,
          },
        });
        showToast("Recorded +60s watch-time & Rs 15.00 gross split to SQLite ledger.");
        await loadAllData();
      } catch (err) {
        showToast(err.message, true);
      }
    });
    actions.push(logWtBtn);
  }

  if (!isLive && item.state === "READY_PUBLISHED") {
    const embedBtn = el("button", {
      type: "button",
      class: "qt-btn qt-btn-ghost qt-btn-compact",
      text: "Inspect Safe Embeds",
    });
    embedBtn.addEventListener("click", () => openEmbedInspector(item.id, "QuantChat"));
    actions.push(embedBtn);
  }

  const studioBtn = el("button", {
    type: "button",
    class: "qt-btn qt-btn-ghost qt-btn-compact",
    text: "Open in Studio",
  });
  studioBtn.addEventListener("click", () => {
    state.activeChannelId = item.channel_id;
    setView("studio");
  });
  actions.push(studioBtn);

  metaRoot.appendChild(metaLeft);
  metaRoot.appendChild(el("div", { class: "qt-stage-meta-actions" }, actions));
}

function renderTheaterSidebar() {
  const queuePanel = document.getElementById("home-side-queue");
  const homeChatPanel = document.getElementById("home-side-chat");
  const liveChatPanel = document.getElementById("live-chat-panel");

  if (queuePanel) {
    queuePanel.replaceChildren();
    const combined = [
      ...state.streams.map((s) => ({ kind: "live", item: s })),
      ...state.vods.map((v) => ({ kind: "vod", item: v })),
    ];
    if (combined.length === 0) {
      queuePanel.appendChild(el("div", { class: "qt-muted", text: "Queue empty. Upload or seed assets to watch." }));
    } else {
      for (const entry of combined) {
        const selected =
          state.stageItem && state.stageItem.kind === entry.kind && state.stageItem.id === entry.item.id;
        const btn = el(
          "button",
          {
            type: "button",
            class: `qt-queue-item${selected ? " is-selected" : ""}`,
          },
          [
            el("div", {
              class: "qt-queue-thumb qt-tabular",
              text: entry.kind === "live" ? entry.item.status : formatDuration(entry.item.duration_ms),
            }),
            el("div", { class: "qt-queue-info" }, [
              el("div", { class: "qt-queue-title", text: entry.item.title }),
              el("div", {
                class: "qt-queue-sub",
                text:
                  entry.kind === "live"
                    ? `${entry.item.ingest_protocol} • ${entry.item.channel_display_name || entry.item.channel_id}`
                    : `${entry.item.state} • ${entry.item.channel_display_name || entry.item.channel_id}`,
              }),
            ]),
          ],
        );
        btn.addEventListener("click", () => {
          state.stageItem = { kind: entry.kind, id: entry.item.id };
          renderAll();
        });
        queuePanel.appendChild(btn);
      }
    }
  }

  for (const target of [homeChatPanel, liveChatPanel]) {
    if (!target) continue;
    target.replaceChildren();
    const msgWrap = el("div", { class: "qt-chat-messages" });
    for (const msg of state.chatMessages) {
      msgWrap.appendChild(
        el("div", { class: "qt-chat-msg" }, [
          el("span", { class: "qt-chat-author", text: `@${msg.author}` }),
          el("span", { text: msg.text }),
        ]),
      );
    }
    const input = el("input", {
      type: "text",
      class: "qt-input",
      placeholder: "Send message to room...",
      "aria-label": "Room chat message",
    });
    const sendBtn = el("button", { type: "submit", class: "qt-btn qt-btn-primary qt-btn-compact", text: "Send" });
    const form = el("form", { class: "qt-chat-form" }, [input, sendBtn]);
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const val = input.value.trim();
      if (!val) return;
      const ch = state.channels.find((c) => c.id === state.activeChannelId);
      state.chatMessages.push({ author: ch ? ch.handle : "creator", text: val });
      if (state.chatMessages.length > 50) state.chatMessages.shift();
      renderTheaterSidebar();
    });
    const container = el("div", { class: "qt-chat-container" }, [msgWrap, form]);
    target.appendChild(container);
  }
}

function renderMediaGrids() {
  const homeGrid = document.getElementById("home-media-grid");
  if (homeGrid) {
    homeGrid.replaceChildren();
    let items = [];
    if (state.homeFilter === "all" || state.homeFilter === "LIVE") {
      for (const s of state.streams) {
        if (state.homeFilter === "LIVE" && s.status !== "LIVE") continue;
        items.push({ kind: "live", item: s });
      }
    }
    if (state.homeFilter !== "LIVE") {
      for (const v of state.vods) {
        if (state.homeFilter !== "all" && v.state !== state.homeFilter) continue;
        items.push({ kind: "vod", item: v });
      }
    }

    if (items.length === 0) {
      const emptySeedBtn = el("button", { type: "button", class: "qt-btn qt-btn-primary", text: "Seed Demo Workspace" });
      emptySeedBtn.addEventListener("click", seedDemoWorkspace);
      homeGrid.appendChild(
        el("div", { class: "qt-empty-card" }, [
          el("h3", { class: "qt-section-title", text: "No matching media in this filter" }),
          el("p", {
            class: "qt-muted",
            text: "Seed a real SQLite demo channel, VOD ladder, and live stream or upload assets in Creator Studio.",
          }),
          emptySeedBtn,
        ]),
      );
    } else {
      for (const entry of items) {
        homeGrid.appendChild(buildMediaCard(entry.kind, entry.item));
      }
    }
  }

  const liveGrid = document.getElementById("live-rooms-grid");
  if (liveGrid) {
    liveGrid.replaceChildren();
    const filteredStreams = state.streams.filter(
      (s) => state.liveFilter === "all" || s.status === state.liveFilter,
    );
    if (filteredStreams.length === 0) {
      const goStudio = el("button", {
        type: "button",
        class: "qt-btn qt-btn-primary",
        text: "Create Live Stream in Studio",
      });
      goStudio.addEventListener("click", () => setView("studio"));
      liveGrid.appendChild(
        el("div", { class: "qt-empty-card" }, [
          el("h3", { class: "qt-section-title", text: "No live rooms match this filter" }),
          el("p", { class: "qt-muted", text: "Issue a reveal-once RTMP/WHIP stream key inside Creator Studio." }),
          goStudio,
        ]),
      );
    } else {
      for (const s of filteredStreams) {
        liveGrid.appendChild(buildMediaCard("live", s));
      }
    }
  }
}

function buildMediaCard(kind, item) {
  const isLive = kind === "live";
  const statusText = isLive ? item.status : item.state;
  const badgeClass =
    statusText === "LIVE" || statusText === "READY_PUBLISHED"
      ? "qt-badge-green"
      : statusText === "TAKEDOWN" || statusText === "MODERATION_HOLD"
        ? "qt-badge-red"
        : statusText === "TRANSCODING"
          ? "qt-badge-amber"
          : "qt-badge-neutral";

  const watchBtn = el("button", {
    type: "button",
    class: "qt-btn qt-btn-secondary qt-btn-compact",
    text: isLive ? "Tune In" : "Watch on Stage",
  });
  watchBtn.addEventListener("click", () => {
    state.stageItem = { kind, id: item.id };
    if (isLive && state.view !== "live") {
      setView("live");
    } else {
      renderAll();
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  const studioBtn = el("button", {
    type: "button",
    class: "qt-btn qt-btn-ghost qt-btn-compact",
    text: "Studio",
  });
  studioBtn.addEventListener("click", () => {
    state.activeChannelId = item.channel_id;
    setView("studio");
  });

  return el("article", { class: "qt-media-card" }, [
    el("div", { class: `qt-thumb${isLive ? " is-live-card" : ""}` }, [
      el("div", { class: "qt-thumb-top" }, [
        el("span", { class: `qt-badge ${badgeClass}`, text: statusText }),
        el("span", {
          class: "qt-badge qt-badge-neutral",
          text: isLive ? item.ingest_protocol : `${item.renditions?.length || 0} HLS/DASH`,
        }),
      ]),
      el("div", { class: "qt-thumb-bottom" }, [
        el("span", { class: "qt-mono qt-muted", text: `@${item.channel_handle || item.channel_id}` }),
        el("span", {
          class: "qt-duration-pill qt-tabular",
          text: isLive ? `v${item.stream_key_version}` : formatDuration(item.duration_ms),
        }),
      ]),
    ]),
    el("div", { class: "qt-card-body" }, [
      el("h3", { class: "qt-card-title", text: item.title }),
      el("div", {
        class: "qt-card-meta",
        text: isLive
          ? `Ingest: ${item.ingest_protocol} • Prefix: ${item.stream_key_prefix}...`
          : `${item.channel_display_name || item.channel_id} • ${item.visibility}`,
      }),
      el("div", { class: "qt-card-actions" }, [watchBtn, studioBtn]),
    ]),
  ]);
}

function renderStudio() {
  const chSelect = document.getElementById("studio-channel-select");
  if (chSelect) {
    chSelect.replaceChildren();
    if (state.channels.length === 0) {
      chSelect.appendChild(el("option", { value: "", text: "No channels — create one" }));
    } else {
      for (const ch of state.channels) {
        const opt = el("option", {
          value: ch.id,
          text: `${ch.display_name} (@${ch.handle})`,
        });
        if (ch.id === state.activeChannelId) opt.selected = true;
        chSelect.appendChild(opt);
      }
    }
  }

  // KPI Cards
  const kpiGrid = document.getElementById("studio-kpi-grid");
  if (kpiGrid) {
    kpiGrid.replaceChildren();
    const wt = state.studioSummary?.watch_time || {
      total_watch_seconds: 0,
      total_qualified_views: 0,
      total_gross_paise: 0,
      total_creator_earning_paise: 0,
      total_platform_fee_paise: 0,
      unsettled_creator_earning_paise: 0,
    };
    const sharePct = state.studioSummary ? `${(state.studioSummary.rev_share_bps / 100).toFixed(2)}%` : "70.00%";
    const kpis = [
      { label: "Total Watch Time", val: formatWatchSeconds(wt.total_watch_seconds), sub: `${wt.total_watch_seconds} seconds` },
      { label: "Qualified Views", val: String(wt.total_qualified_views), sub: "Across QuanTube / Embeds" },
      { label: "Gross Revenue", val: formatPaise(wt.total_gross_paise), sub: "Integer paise ledger" },
      { label: `Creator Share (${sharePct})`, val: formatPaise(wt.total_creator_earning_paise), sub: `Platform fee ${formatPaise(wt.total_platform_fee_paise)}` },
      { label: "Unsettled Balance", val: formatPaise(wt.unsettled_creator_earning_paise), sub: "Ready for QuantPay batch" },
    ];
    for (const k of kpis) {
      kpiGrid.appendChild(
        el("div", { class: "qt-kpi-card" }, [
          el("div", { class: "qt-kpi-label", text: k.label }),
          el("div", { class: "qt-kpi-val qt-tabular", text: k.val }),
          el("div", { class: "qt-kpi-sub qt-tabular", text: k.sub }),
        ]),
      );
    }
  }

  // Split cards inside Panel 4
  const splitCards = document.getElementById("studio-split-cards");
  if (splitCards) {
    splitCards.replaceChildren();
    const wt = state.studioSummary?.watch_time || {
      total_gross_paise: 0,
      total_creator_earning_paise: 0,
      unsettled_creator_earning_paise: 0,
    };
    const estTds = Math.floor((wt.unsettled_creator_earning_paise * 1000) / 10000);
    const estNet = wt.unsettled_creator_earning_paise - estTds;
    const rows = [
      { label: "Unsettled Creator Split", val: formatPaise(wt.unsettled_creator_earning_paise) },
      { label: "Projected 10% TDS", val: formatPaise(estTds) },
      { label: "Projected Net QuantPay", val: formatPaise(estNet) },
    ];
    for (const r of rows) {
      splitCards.appendChild(
        el("div", { class: "qt-split-card" }, [
          el("div", { class: "qt-split-label", text: r.label }),
          el("div", { class: "qt-split-val qt-tabular", text: r.val }),
        ]),
      );
    }
  }

  // VOD Pipeline List
  const channelVods = state.activeChannelId
    ? state.vods.filter((v) => v.channel_id === state.activeChannelId)
    : state.vods;
  const vodCountBadge = document.getElementById("studio-vod-count");
  if (vodCountBadge) vodCountBadge.textContent = `${channelVods.length} assets`;

  const vodList = document.getElementById("studio-vod-list");
  if (vodList) {
    vodList.replaceChildren();
    if (channelVods.length === 0) {
      vodList.appendChild(el("div", { class: "qt-muted", text: "No VOD assets on this channel yet." }));
    } else {
      for (const vod of channelVods) {
        const s1Done = ["UPLOADED", "TRANSCODING", "READY_PUBLISHED", "MODERATION_HOLD"].includes(vod.state);
        const s2Class =
          vod.state === "TRANSCODING"
            ? "is-active"
            : vod.state === "READY_PUBLISHED" || vod.state === "MODERATION_HOLD"
              ? "is-done"
              : "";
        const s3Class =
          vod.state === "READY_PUBLISHED" ? "is-done" : vod.state === "MODERATION_HOLD" ? "is-hold" : "";

        const actionBtns = [];
        if (vod.state === "UPLOADED") {
          const startBtn = el("button", { type: "button", class: "qt-btn qt-btn-primary qt-btn-compact", text: "Start LGPL Transcode" });
          startBtn.addEventListener("click", async () => {
            try {
              await apiRequest(`/v1/vod/${encodeURIComponent(vod.id)}/transcode`, {
                method: "POST",
                body: FFMPEG_PRESETS["lgpl-openh264"],
              });
              showToast(`VOD ${vod.id} entered TRANSCODING (LGPL dynamic libopenh264).`);
              await loadAllData();
            } catch (err) {
              showToast(err.message, true);
            }
          });
          const gplTestBtn = el("button", { type: "button", class: "qt-btn qt-btn-danger-outline qt-btn-compact", text: "Test GPL Reject" });
          gplTestBtn.addEventListener("click", async () => {
            try {
              await apiRequest(`/v1/vod/${encodeURIComponent(vod.id)}/transcode`, {
                method: "POST",
                body: FFMPEG_PRESETS["gpl-libx264"],
              });
            } catch (err) {
              showToast(`Blocked (${err.status} ${err.code}): ${err.message}`, true);
            }
          });
          actionBtns.push(startBtn, gplTestBtn);
        } else if (vod.state === "TRANSCODING") {
          const pubBtn = el("button", { type: "button", class: "qt-btn qt-btn-primary qt-btn-compact", text: "Publish HLS/DASH" });
          pubBtn.addEventListener("click", async () => {
            try {
              await apiRequest(`/v1/vod/${encodeURIComponent(vod.id)}/complete`, {
                method: "POST",
                body: { duration_ms: vod.duration_ms || 180000 },
              });
              showToast(`VOD ${vod.id} published to READY_PUBLISHED.`);
              await loadAllData();
            } catch (err) {
              showToast(err.message, true);
            }
          });
          const holdBtn = el("button", { type: "button", class: "qt-btn qt-btn-danger-outline qt-btn-compact", text: "Moderation Hold" });
          holdBtn.addEventListener("click", async () => {
            try {
              await apiRequest(`/v1/vod/${encodeURIComponent(vod.id)}/complete`, {
                method: "POST",
                body: { moderation_hold: true, moderation_reason: "Copyright match review" },
              });
              showToast(`VOD ${vod.id} placed on MODERATION_HOLD.`);
              await loadAllData();
            } catch (err) {
              showToast(err.message, true);
            }
          });
          actionBtns.push(pubBtn, holdBtn);
        } else if (vod.state === "READY_PUBLISHED") {
          const watchBtn = el("button", { type: "button", class: "qt-btn qt-btn-secondary qt-btn-compact", text: "Open in Stage" });
          watchBtn.addEventListener("click", () => {
            state.stageItem = { kind: "vod", id: vod.id };
            setView("home");
          });
          const embedBtn = el("button", { type: "button", class: "qt-btn qt-btn-ghost qt-btn-compact", text: "Embeds" });
          embedBtn.addEventListener("click", () => openEmbedInspector(vod.id, "QuantChat"));
          const holdBtn = el("button", { type: "button", class: "qt-btn qt-btn-danger-outline qt-btn-compact", text: "Hold" });
          holdBtn.addEventListener("click", async () => {
            try {
              await apiRequest(`/v1/vod/${encodeURIComponent(vod.id)}/moderation`, {
                method: "POST",
                body: { action: "HOLD", reason: "Creator Studio compliance hold", actor_id: "creator:studio" },
              });
              showToast(`VOD ${vod.id} moved to MODERATION_HOLD.`);
              await loadAllData();
            } catch (err) {
              showToast(err.message, true);
            }
          });
          actionBtns.push(watchBtn, embedBtn, holdBtn);
        } else if (vod.state === "MODERATION_HOLD") {
          const releaseBtn = el("button", { type: "button", class: "qt-btn qt-btn-secondary qt-btn-compact", text: "Release Hold" });
          releaseBtn.addEventListener("click", async () => {
            try {
              await apiRequest(`/v1/vod/${encodeURIComponent(vod.id)}/moderation`, {
                method: "POST",
                body: { action: "RELEASE", reason: "Cleared by studio review", actor_id: "creator:studio" },
              });
              showToast(`VOD ${vod.id} released to READY_PUBLISHED.`);
              await loadAllData();
            } catch (err) {
              showToast(err.message, true);
            }
          });
          actionBtns.push(releaseBtn);
        }

        vodList.appendChild(
          el("div", { class: "qt-item-card" }, [
            el("div", { class: "qt-item-top" }, [
              el("div", {}, [
                el("div", { class: "qt-item-title", text: vod.title }),
                el("div", { class: "qt-item-sub qt-mono", text: `${vod.id} • ${vod.storage_key}` }),
              ]),
              el("span", {
                class: `qt-badge ${vod.state === "READY_PUBLISHED" ? "qt-badge-green" : vod.state === "MODERATION_HOLD" ? "qt-badge-red" : "qt-badge-amber"}`,
                text: vod.state,
              }),
            ]),
            el("div", { class: "qt-stepper" }, [
              el("div", { class: `qt-step${s1Done ? " is-done" : ""}`, text: "1. UPLOADED" }),
              el("div", { class: `qt-step ${s2Class}`, text: "2. TRANSCODING" }),
              el("div", {
                class: `qt-step ${s3Class}`,
                text: vod.state === "MODERATION_HOLD" ? "3. MODERATION_HOLD" : "3. READY_PUBLISHED",
              }),
            ]),
            el("div", { class: "qt-item-actions" }, actionBtns),
          ]),
        );
      }
    }
  }

  // Reveal-Once Box
  const revealBox = document.getElementById("reveal-once-box");
  const revealVal = document.getElementById("reveal-once-key-value");
  const revealIngest = document.getElementById("reveal-once-ingest-url");
  if (revealBox && revealVal && revealIngest) {
    if (state.revealOnceKey) {
      revealBox.classList.remove("is-hidden");
      revealVal.textContent = state.revealOnceKey.key;
      revealIngest.textContent = `RTMP: ${state.revealOnceKey.rtmpUrl} | WHIP: ${state.revealOnceKey.whipUrl}`;
    } else {
      revealBox.classList.add("is-hidden");
    }
  }

  // Live Streams List
  const channelStreams = state.activeChannelId
    ? state.streams.filter((s) => s.channel_id === state.activeChannelId)
    : state.streams;
  const liveCountBadge = document.getElementById("studio-live-count");
  if (liveCountBadge) liveCountBadge.textContent = `${channelStreams.length} streams`;

  const liveList = document.getElementById("studio-live-list");
  if (liveList) {
    liveList.replaceChildren();
    if (channelStreams.length === 0) {
      liveList.appendChild(el("div", { class: "qt-muted", text: "No live stream keys issued for this channel yet." }));
    } else {
      for (const stream of channelStreams) {
        const isTakedown = stream.status === "TAKEDOWN";
        const isLiveNow = stream.status === "LIVE";
        const cachedKey = state.sessionStreamKeys.get(stream.id);

        const controls = [];
        if (!isTakedown) {
          const pubBtn = el("button", {
            type: "button",
            class: "qt-btn qt-btn-secondary qt-btn-compact",
            text: isLiveNow ? "Simulate Unpublish" : `Simulate ${stream.ingest_protocol} Publish`,
          });
          pubBtn.addEventListener("click", async () => {
            const keyToUse = cachedKey || window.prompt("Enter stream key for ingest hook verification:", "");
            if (!keyToUse) return;
            const hookProto = stream.ingest_protocol === "WHIP" ? "whip" : "rtmp";
            try {
              await apiRequest(`/v1/live/hooks/${hookProto}`, {
                method: "POST",
                body: {
                  action: isLiveNow ? "unpublish" : "publish",
                  protocol: stream.ingest_protocol,
                  stream_id: stream.id,
                  stream_key: keyToUse,
                },
              });
              showToast(`Stream ${stream.id} ${isLiveNow ? "unpublished (ENDED)" : "authenticated and LIVE"}.`);
              await loadAllData();
            } catch (err) {
              showToast(`Ingest hook rejected (${err.status} ${err.code}): ${err.message}`, true);
            }
          });

          const rotateBtn = el("button", {
            type: "button",
            class: "qt-btn qt-btn-ghost qt-btn-compact",
            text: "Rotate Key",
          });
          rotateBtn.addEventListener("click", async () => {
            try {
              const res = await apiRequest(`/v1/live/streams/${encodeURIComponent(stream.id)}/rotate-key`, {
                method: "POST",
                body: { actor_id: "creator:studio" },
              });
              state.sessionStreamKeys.set(stream.id, res.json.stream_key);
              state.revealOnceKey = {
                streamId: stream.id,
                title: stream.title,
                key: res.json.stream_key,
                rtmpUrl: res.json.stream.rtmp_ingest_url,
                whipUrl: res.json.stream.whip_ingest_url,
                protocol: res.json.stream.ingest_protocol,
              };
              showToast(`Rotated stream key to v${res.json.stream.stream_key_version} (reveal-once).`);
              await loadAllData();
            } catch (err) {
              showToast(err.message, true);
            }
          });
          controls.push(pubBtn, rotateBtn);
        }

        const watchRoomBtn = el("button", {
          type: "button",
          class: "qt-btn qt-btn-ghost qt-btn-compact",
          text: "Open Room",
        });
        watchRoomBtn.addEventListener("click", () => {
          state.stageItem = { kind: "live", id: stream.id };
          setView("live");
        });
        controls.push(watchRoomBtn);

        const cardChildren = [
          el("div", { class: "qt-item-top" }, [
            el("div", {}, [
              el("div", { class: "qt-item-title", text: stream.title }),
              el("div", {
                class: "qt-item-sub qt-mono",
                text: `${stream.id} • ${stream.ingest_protocol} • Prefix ${stream.stream_key_prefix}... (v${stream.stream_key_version})`,
              }),
            ]),
            el("span", {
              class: `qt-badge ${isLiveNow ? "qt-badge-green" : isTakedown ? "qt-badge-red" : "qt-badge-violet"}`,
              text: stream.status,
            }),
          ]),
          el("div", { class: "qt-item-sub qt-mono", text: `Ingest: ${stream.ingest_protocol === "WHIP" ? stream.whip_ingest_url : stream.rtmp_ingest_url}` }),
          el("div", { class: "qt-item-actions" }, controls),
        ];

        if (!isTakedown) {
          const reasonInput = el("input", {
            type: "text",
            class: "qt-input",
            value: "Emergency T&S kill-switch",
            "aria-label": `Takedown reason for ${stream.title}`,
          });
          const killBtn = el("button", {
            type: "button",
            class: "qt-btn qt-btn-danger qt-btn-compact",
            text: "Instant Takedown Kill-Switch",
          });
          killBtn.addEventListener("click", async () => {
            try {
              const res = await apiRequest(`/v1/live/streams/${encodeURIComponent(stream.id)}/takedown`, {
                method: "POST",
                body: { reason: reasonInput.value.trim() || "Emergency kill-switch", actor_id: "creator:studio" },
              });
              if (state.revealOnceKey?.streamId === stream.id) state.revealOnceKey = null;
              showToast(
                `TAKEDOWN active: key_revoked=${res.json.kill_switch.key_revoked}, edge_purge=${res.json.kill_switch.edge_purge_required}`,
              );
              await loadAllData();
            } catch (err) {
              showToast(err.message, true);
            }
          });
          cardChildren.push(el("div", { class: "qt-takedown-row" }, [reasonInput, killBtn]));
        } else {
          cardChildren.push(
            el("div", {
              class: "qt-text-danger qt-mono",
              text: `Revoked (${stream.takedown_at || "active"}): ${stream.takedown_reason}`,
            }),
          );
        }

        liveList.appendChild(el("div", { class: "qt-item-card" }, cardChildren));
      }
    }
  }

  // Payout Batches Table
  const tbody = document.getElementById("studio-payout-tbody");
  if (tbody) {
    tbody.replaceChildren();
    if (state.payoutBatches.length === 0) {
      tbody.appendChild(
        el("tr", {}, [
          el("td", { colspan: "7", class: "qt-muted", text: "No QuantPay payout batches compiled yet." }),
        ]),
      );
    } else {
      for (const b of [...state.payoutBatches].reverse()) {
        tbody.appendChild(
          el("tr", {}, [
            el("td", { class: "qt-mono", text: b.id.slice(0, 18) }),
            el("td", {}, [el("span", { class: "qt-badge qt-badge-green", text: b.status })]),
            el("td", { class: "qt-num qt-tabular", text: formatWatchSeconds(b.total_watch_seconds) }),
            el("td", { class: "qt-num qt-tabular", text: formatPaise(b.total_gross_paise) }),
            el("td", { class: "qt-num qt-tabular", text: formatPaise(b.total_creator_payout_paise) }),
            el("td", { class: "qt-num qt-tabular", text: formatPaise(b.total_tds_paise) }),
            el("td", { class: "qt-num qt-tabular", text: formatPaise(b.total_net_paise) }),
          ]),
        );
      }
    }
  }
}

function renderSwitcherPopover() {
  const chList = document.getElementById("switcher-channel-list");
  if (chList) {
    chList.replaceChildren();
    for (const ch of state.channels) {
      const active = ch.id === state.activeChannelId;
      const btn = el(
        "button",
        {
          type: "button",
          class: `qt-rail-channel-btn${active ? " is-active" : ""}`,
        },
        [
          el("span", { class: "qt-rail-ch-dot", text: ch.display_name.slice(0, 2).toUpperCase() }),
          el("span", { class: "qt-rail-ch-info" }, [
            el("span", { class: "qt-rail-ch-name", text: ch.display_name }),
            el("span", { class: "qt-rail-ch-handle qt-mono", text: `@${ch.handle}` }),
          ]),
        ],
      );
      btn.addEventListener("click", () => {
        selectChannel(ch.id);
        closeSwitcher();
      });
      chList.appendChild(btn);
    }
  }

  const appGrid = document.getElementById("switcher-app-grid");
  if (appGrid && appGrid.children.length === 0) {
    for (const app of CONSUMER_ECOSYSTEM_APPS) {
      appGrid.appendChild(
        el(
          "a",
          {
            class: "qt-app-tile",
            href: app.href,
            target: "_blank",
            rel: "noopener noreferrer",
          },
          [svgIcon(app.icon, 16), el("span", { text: app.name })],
        ),
      );
    }
  }
}

function renderAll() {
  renderHeaderAndRail();
  renderCinemaStage("home-stage-root", "home-stage-meta", "any");
  renderCinemaStage("live-stage-root", "live-stage-meta", "live");
  renderTheaterSidebar();
  renderMediaGrids();
  renderStudio();
  renderSwitcherPopover();
}

async function openEmbedInspector(vodId, consumer) {
  state.embedInspect = { vodId, consumer };
  const modal = document.getElementById("embed-modal");
  const pre = document.getElementById("embed-json-pre");
  for (const tab of document.querySelectorAll("[data-embed-consumer]")) {
    tab.classList.toggle("is-active", tab.getAttribute("data-embed-consumer") === consumer);
  }
  if (modal) modal.classList.remove("is-hidden");
  if (pre) pre.textContent = "Loading safe embed contract...";
  try {
    const res = await apiRequest(
      `/v1/embed/vod/${encodeURIComponent(vodId)}?consumer=${encodeURIComponent(consumer)}&cellular_cap=${state.dataSaver}`,
    );
    if (pre) pre.textContent = JSON.stringify(res.json.embed, null, 2);
  } catch (err) {
    if (pre) pre.textContent = JSON.stringify({ error: err.code, message: err.message }, null, 2);
  }
}

async function runFfmpegPreset(presetKey) {
  const out = document.getElementById("ffmpeg-validator-output");
  const profile = FFMPEG_PRESETS[presetKey];
  if (!profile || !out) return;
  out.replaceChildren(el("span", { class: "qt-muted", text: "Validating profile..." }));
  try {
    const res = await apiRequest("/v1/ffmpeg/validate", { method: "POST", body: profile });
    out.replaceChildren(
      el("div", { class: "qt-badge qt-badge-green", text: "200 OK — LGPL_DYNAMIC_ONLY" }),
      el("pre", { class: "qt-code-block qt-mono", text: JSON.stringify(res.json.sanitizedProfile, null, 2) }),
    );
  } catch (err) {
    out.replaceChildren(
      el("div", { class: "qt-badge qt-badge-red", text: `${err.status} REJECTED` }),
      el("pre", { class: "qt-code-block qt-mono", text: JSON.stringify(err.payload || { message: err.message }, null, 2) }),
    );
  }
}

async function seedDemoWorkspace() {
  try {
    let channel = state.channels[0];
    if (!channel) {
      const suffix = String(Date.now()).slice(-4);
      const chRes = await apiRequest("/v1/channels", {
        method: "POST",
        body: {
          handle: `quant.cinema.${suffix}`,
          owner_quant_id: "qid_creator_demo",
          display_name: "QuanTube Originals",
          rev_share_bps: 7000,
        },
      });
      channel = chRes.json.channel;
      state.activeChannelId = channel.id;
    }

    // Create & publish a VOD if channel has < 1 published VOD
    const existingPublished = state.vods.some((v) => v.channel_id === channel.id && v.state === "READY_PUBLISHED");
    if (!existingPublished) {
      const vodRes = await apiRequest("/v1/vod", {
        method: "POST",
        body: {
          channel_id: channel.id,
          title: "QuanTube LGPL Adaptive HLS & DASH Cinema Pipeline",
          storage_key: `r2://quant-tube-raw/cinema-${Date.now()}.mp4`,
          visibility: "PUBLIC",
          duration_ms: 215000,
        },
      });
      const vodId = vodRes.json.vod.id;
      await apiRequest(`/v1/vod/${encodeURIComponent(vodId)}/transcode`, {
        method: "POST",
        body: FFMPEG_PRESETS["lgpl-openh264"],
      });
      await apiRequest(`/v1/vod/${encodeURIComponent(vodId)}/complete`, {
        method: "POST",
        body: { duration_ms: 215000 },
      });
      await apiRequest("/v1/studio/watch-time", {
        method: "POST",
        body: {
          channel_id: channel.id,
          vod_id: vodId,
          viewer_hash: "vh_demo_seed",
          surface: "QuanTube",
          watch_seconds: 900,
          qualified_views: 4,
          gross_paise: 25000,
        },
      });
    }

    // Create & start a live stream if none exist on channel
    const existingStream = state.streams.some((s) => s.channel_id === channel.id);
    if (!existingStream) {
      const liveRes = await apiRequest("/v1/live/streams", {
        method: "POST",
        body: {
          channel_id: channel.id,
          title: "QuanTube Live Engineering Room",
          ingest_protocol: "WHIP",
        },
      });
      const streamId = liveRes.json.stream.id;
      const streamKey = liveRes.json.stream_key;
      state.sessionStreamKeys.set(streamId, streamKey);
      state.revealOnceKey = {
        streamId,
        title: liveRes.json.stream.title,
        key: streamKey,
        rtmpUrl: liveRes.json.stream.rtmp_ingest_url,
        whipUrl: liveRes.json.stream.whip_ingest_url,
        protocol: "WHIP",
      };
      await apiRequest("/v1/live/hooks/whip", {
        method: "POST",
        body: {
          action: "publish",
          protocol: "WHIP",
          stream_id: streamId,
          stream_key: streamKey,
        },
      });
    }

    showToast("Demo workspace seeded with real SQLite records.");
    await loadAllData();
  } catch (err) {
    showToast(err.message, true);
  }
}

/* CMD+K COMMAND PALETTE */
function getCmdkItems() {
  const q = state.cmdk.query.trim().toLowerCase();
  const items = [];

  if (state.cmdk.scope === "all" || state.cmdk.scope === "actions") {
    const actions = [
      { id: "act-home", title: "Go to Home Cinema", sub: "Switch to primary watch feed", tag: "Nav", run: () => setView("home") },
      { id: "act-live", title: "Go to Live Rooms", sub: "LL-HLS / WHIP live broadcasts", tag: "Nav", run: () => setView("live") },
      { id: "act-studio", title: "Open Creator Studio", sub: "VOD transcodes, stream keys & QuantPay", tag: "Studio", run: () => setView("studio") },
      { id: "act-seed", title: "Seed Demo Workspace", sub: "Create channel, VOD & live stream in SQLite", tag: "Action", run: () => seedDemoWorkspace() },
      { id: "act-lgpl", title: "Validate LGPL FFmpeg Profile", sub: "Jump to FFmpeg compliance guard", tag: "Guard", run: () => { setView("studio"); runFfmpegPreset("lgpl-openh264"); } },
    ];
    items.push(...actions);
  }

  if (state.cmdk.scope === "all" || state.cmdk.scope === "vod") {
    for (const v of state.vods) {
      items.push({
        id: `vod-${v.id}`,
        title: v.title,
        sub: `VOD • ${v.state} • @${v.channel_handle || v.channel_id}`,
        tag: "VOD",
        run: () => {
          state.stageItem = { kind: "vod", id: v.id };
          setView("home");
        },
      });
    }
  }

  if (state.cmdk.scope === "all" || state.cmdk.scope === "live") {
    for (const s of state.streams) {
      items.push({
        id: `live-${s.id}`,
        title: s.title,
        sub: `LIVE (${s.status}) • ${s.ingest_protocol} • @${s.channel_handle || s.channel_id}`,
        tag: s.status,
        run: () => {
          state.stageItem = { kind: "live", id: s.id };
          setView("live");
        },
      });
    }
  }

  const filtered = q
    ? items.filter((it) => it.title.toLowerCase().includes(q) || it.sub.toLowerCase().includes(q))
    : items;

  if (q) {
    filtered.push({
      id: "ask-quanti",
      title: `Ask Quanti about "${state.cmdk.query.trim()}"`,
      sub: "Handoff query to Quanty research (tube.captions scope)",
      tag: "Quanti AI",
      run: () => {
        window.open(`https://y.quantrinity.in/?q=${encodeURIComponent(state.cmdk.query.trim())}`, "_blank", "noopener,noreferrer");
      },
    });
  }

  return filtered;
}

function renderCmdkResults() {
  const list = document.getElementById("cmdk-results");
  if (!list) return;
  const items = getCmdkItems();
  if (state.cmdk.selectedIndex >= items.length) state.cmdk.selectedIndex = 0;
  list.replaceChildren();

  if (items.length === 0) {
    list.appendChild(el("div", { class: "qt-muted", text: "No matching items." }));
    return;
  }

  items.forEach((item, idx) => {
    const row = el(
      "button",
      {
        type: "button",
        role: "option",
        "aria-selected": idx === state.cmdk.selectedIndex ? "true" : "false",
        class: `qt-cmdk-row${idx === state.cmdk.selectedIndex ? " is-selected" : ""}`,
      },
      [
        el("div", { class: "qt-cmdk-row-main" }, [
          el("div", { class: "qt-cmdk-row-title", text: item.title }),
          el("div", { class: "qt-cmdk-row-sub", text: item.sub }),
        ]),
        el("span", { class: "qt-badge qt-badge-neutral", text: item.tag }),
      ],
    );
    row.addEventListener("click", () => {
      closeCmdk();
      item.run();
    });
    list.appendChild(row);
  });
}

function openCmdk() {
  state.cmdk.open = true;
  state.cmdk.lastFocus = document.activeElement;
  state.cmdk.selectedIndex = 0;
  const modal = document.getElementById("cmdk-modal");
  const input = document.getElementById("cmdk-input");
  if (modal) modal.classList.remove("is-hidden");
  renderCmdkResults();
  if (input) {
    input.value = state.cmdk.query;
    input.focus();
  }
}

function closeCmdk() {
  state.cmdk.open = false;
  const modal = document.getElementById("cmdk-modal");
  if (modal) modal.classList.add("is-hidden");
  if (state.cmdk.lastFocus && typeof state.cmdk.lastFocus.focus === "function") {
    state.cmdk.lastFocus.focus();
  }
}

function openSwitcher() {
  document.getElementById("switcher-backdrop")?.classList.remove("is-hidden");
  document.getElementById("switcher-popover")?.classList.remove("is-hidden");
  document.getElementById("switcher-trigger")?.setAttribute("aria-expanded", "true");
}

function closeSwitcher() {
  document.getElementById("switcher-backdrop")?.classList.add("is-hidden");
  document.getElementById("switcher-popover")?.classList.add("is-hidden");
  document.getElementById("switcher-trigger")?.setAttribute("aria-expanded", "false");
}

function wireEvents() {
  // Navigation
  for (const btn of document.querySelectorAll("[data-nav-view]")) {
    btn.addEventListener("click", () => setView(btn.getAttribute("data-nav-view")));
  }

  document.getElementById("brand-home-link")?.addEventListener("click", (e) => {
    e.preventDefault();
    setView("home");
  });

  document.getElementById("go-live-shortcut")?.addEventListener("click", () => setView("studio"));
  document.getElementById("open-studio-btn-home")?.addEventListener("click", () => setView("studio"));
  document.getElementById("live-to-studio-key-btn")?.addEventListener("click", () => setView("studio"));
  document.getElementById("seed-demo-btn-home")?.addEventListener("click", seedDemoWorkspace);
  document.getElementById("studio-seed-btn")?.addEventListener("click", seedDemoWorkspace);
  document.getElementById("studio-refresh-btn")?.addEventListener("click", loadAllData);

  document.getElementById("lgpl-header-pill")?.addEventListener("click", () => {
    setView("studio");
    runFfmpegPreset("lgpl-openh264");
  });

  // Home filter chips
  for (const chip of document.querySelectorAll("#home-filter-chips [data-filter]")) {
    chip.addEventListener("click", () => {
      state.homeFilter = chip.getAttribute("data-filter");
      for (const c of document.querySelectorAll("#home-filter-chips [data-filter]")) {
        c.classList.toggle("is-active", c === chip);
      }
      renderMediaGrids();
    });
  }

  // Live filter chips
  for (const chip of document.querySelectorAll("#live-filter-chips [data-live-filter]")) {
    chip.addEventListener("click", () => {
      state.liveFilter = chip.getAttribute("data-live-filter");
      for (const c of document.querySelectorAll("#live-filter-chips [data-live-filter]")) {
        c.classList.toggle("is-active", c === chip);
      }
      renderMediaGrids();
    });
  }

  // Data Saver Toggle
  document.getElementById("data-saver-toggle")?.addEventListener("click", (e) => {
    state.dataSaver = !state.dataSaver;
    e.currentTarget.classList.toggle("is-active", state.dataSaver);
    e.currentTarget.setAttribute("aria-pressed", state.dataSaver ? "true" : "false");
    renderCinemaStage("home-stage-root", "home-stage-meta", "any");
    renderCinemaStage("live-stage-root", "live-stage-meta", "live");
  });

  // Theater sidebar tabs
  for (const tab of document.querySelectorAll("[data-side-tab]")) {
    tab.addEventListener("click", () => {
      const target = tab.getAttribute("data-side-tab");
      state.homeSideTab = target;
      for (const t of document.querySelectorAll("[data-side-tab]")) {
        t.classList.toggle("is-active", t === tab);
      }
      document.getElementById("home-side-queue")?.classList.toggle("is-active", target === "queue");
      document.getElementById("home-side-chat")?.classList.toggle("is-active", target === "chat");
    });
  }

  // Studio channel select
  document.getElementById("studio-channel-select")?.addEventListener("change", (e) => {
    if (e.target.value) selectChannel(e.target.value);
  });

  // Upload VOD Form
  document.getElementById("vod-upload-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.activeChannelId) {
      showToast("Create or select a channel first.", true);
      return;
    }
    const title = document.getElementById("vod-title-input").value.trim();
    const storageKey = document.getElementById("vod-storage-input").value.trim();
    const visibility = document.getElementById("vod-visibility-select").value;
    const durationSec = Number.parseInt(document.getElementById("vod-duration-input").value, 10) || 120;
    try {
      await apiRequest("/v1/vod", {
        method: "POST",
        body: {
          channel_id: state.activeChannelId,
          title,
          storage_key: storageKey,
          visibility,
          duration_ms: durationSec * 1000,
        },
      });
      document.getElementById("vod-title-input").value = "";
      showToast("VOD uploaded in UPLOADED state.");
      await loadAllData();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // FFmpeg Presets
  for (const btn of document.querySelectorAll("[data-ffmpeg-preset]")) {
    btn.addEventListener("click", () => runFfmpegPreset(btn.getAttribute("data-ffmpeg-preset")));
  }

  // Live Create Form
  document.getElementById("live-create-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.activeChannelId) {
      showToast("Create or select a channel first.", true);
      return;
    }
    const title = document.getElementById("live-title-input").value.trim();
    const protocol = document.getElementById("live-protocol-select").value;
    try {
      const res = await apiRequest("/v1/live/streams", {
        method: "POST",
        body: {
          channel_id: state.activeChannelId,
          title,
          ingest_protocol: protocol,
        },
      });
      document.getElementById("live-title-input").value = "";
      state.sessionStreamKeys.set(res.json.stream.id, res.json.stream_key);
      state.revealOnceKey = {
        streamId: res.json.stream.id,
        title: res.json.stream.title,
        key: res.json.stream_key,
        rtmpUrl: res.json.stream.rtmp_ingest_url,
        whipUrl: res.json.stream.whip_ingest_url,
        protocol: res.json.stream.ingest_protocol,
      };
      showToast("Live stream created. Copy reveal-once stream key now.");
      await loadAllData();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  document.getElementById("reveal-once-dismiss")?.addEventListener("click", () => {
    state.revealOnceKey = null;
    renderStudio();
  });

  document.getElementById("reveal-once-copy")?.addEventListener("click", async () => {
    if (!state.revealOnceKey?.key) return;
    try {
      await navigator.clipboard.writeText(state.revealOnceKey.key);
      showToast("Stream key copied to clipboard.");
    } catch {
      showToast("Select and copy the key manually.", true);
    }
  });

  // Watch-Time Form
  document.getElementById("watch-time-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!state.activeChannelId) {
      showToast("Create or select a channel first.", true);
      return;
    }
    const vod = state.vods.find((v) => v.channel_id === state.activeChannelId && v.state !== "MODERATION_HOLD");
    const stream = state.streams.find((s) => s.channel_id === state.activeChannelId && s.status !== "TAKEDOWN");
    if (!vod && !stream) {
      showToast("Upload a VOD or create a live stream on this channel first.", true);
      return;
    }
    const surface = document.getElementById("wt-surface-select").value;
    const watchSeconds = Number.parseInt(document.getElementById("wt-seconds-input").value, 10) || 60;
    const grossPaise = Number.parseInt(document.getElementById("wt-gross-input").value, 10) || 0;
    try {
      const res = await apiRequest("/v1/studio/watch-time", {
        method: "POST",
        body: {
          channel_id: state.activeChannelId,
          ...(vod ? { vod_id: vod.id } : { stream_id: stream.id }),
          viewer_hash: `vh_studio_${Date.now()}`,
          surface,
          watch_seconds: watchSeconds,
          qualified_views: 1,
          gross_paise: grossPaise,
        },
      });
      showToast(
        `Watch-time logged: Creator ${formatPaise(res.json.entry.creator_earning_paise)} / Platform ${formatPaise(res.json.entry.platform_fee_paise)}`,
      );
      await loadAllData();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // Payout Batch Form
  const idempInput = document.getElementById("payout-idempotency-input");
  if (idempInput && !idempInput.value) {
    idempInput.value = `qtb-payout-${Date.now()}`;
  }
  document.getElementById("payout-batch-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const idempotencyKey = document.getElementById("payout-idempotency-input").value.trim();
    const tdsBps = Number.parseInt(document.getElementById("payout-tds-input").value, 10) || 0;
    try {
      const res = await apiRequest("/v1/studio/payouts/batches", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: {
          period_start: "2025-01-01T00:00:00.000Z",
          period_end: "2030-01-01T00:00:00.000Z",
          tds_bps: tdsBps,
        },
      });
      const replayed = res.json.idempotent_replay;
      showToast(
        replayed
          ? `Idempotent replay: Batch ${res.json.batch.id.slice(0, 14)} returned unchanged.`
          : `QuantPay batch created: Net ${formatPaise(res.json.batch.total_net_paise)}`,
      );
      document.getElementById("payout-idempotency-input").value = `qtb-payout-${Date.now()}`;
      await loadAllData();
    } catch (err) {
      showToast(`Payout error (${err.status}): ${err.message}`, true);
    }
  });

  // Switcher
  document.getElementById("switcher-trigger")?.addEventListener("click", () => {
    const pop = document.getElementById("switcher-popover");
    if (pop?.classList.contains("is-hidden")) openSwitcher();
    else closeSwitcher();
  });
  document.getElementById("switcher-backdrop")?.addEventListener("click", closeSwitcher);
  document.getElementById("switcher-close-btn")?.addEventListener("click", closeSwitcher);

  for (const orgBtn of document.querySelectorAll("#switcher-org-pills [data-org-id]")) {
    orgBtn.addEventListener("click", () => {
      state.orgId = orgBtn.getAttribute("data-org-id");
      for (const b of document.querySelectorAll("#switcher-org-pills [data-org-id]")) {
        b.classList.toggle("is-active", b === orgBtn);
      }
      renderHeaderAndRail();
      showToast(`Switched QuantID context to ${state.orgId === "personal" ? "Personal" : "Quantrinity Studio Org"}.`);
    });
  }

  // Cmd+K triggers & keyboard shortcuts
  document.getElementById("cmdk-trigger")?.addEventListener("click", openCmdk);
  document.getElementById("mob-nav-search")?.addEventListener("click", openCmdk);
  document.getElementById("cmdk-close-btn")?.addEventListener("click", closeCmdk);
  document.getElementById("cmdk-modal")?.addEventListener("click", (e) => {
    if (e.target.id === "cmdk-modal") closeCmdk();
  });

  document.getElementById("cmdk-input")?.addEventListener("input", (e) => {
    state.cmdk.query = e.target.value;
    state.cmdk.selectedIndex = 0;
    renderCmdkResults();
  });

  for (const scBtn of document.querySelectorAll("[data-cmdk-scope]")) {
    scBtn.addEventListener("click", () => {
      state.cmdk.scope = scBtn.getAttribute("data-cmdk-scope");
      for (const b of document.querySelectorAll("[data-cmdk-scope]")) {
        b.classList.toggle("is-active", b === scBtn);
      }
      state.cmdk.selectedIndex = 0;
      renderCmdkResults();
    });
  }

  window.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (state.cmdk.open) closeCmdk();
      else openCmdk();
      return;
    }
    if (state.cmdk.open) {
      const items = getCmdkItems();
      if (e.key === "Escape") {
        e.preventDefault();
        closeCmdk();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        if (items.length > 0) {
          state.cmdk.selectedIndex = (state.cmdk.selectedIndex + 1) % items.length;
          renderCmdkResults();
        }
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (items.length > 0) {
          state.cmdk.selectedIndex = (state.cmdk.selectedIndex - 1 + items.length) % items.length;
          renderCmdkResults();
        }
      } else if (e.key === "Enter") {
        e.preventDefault();
        const selected = items[state.cmdk.selectedIndex];
        if (selected) {
          closeCmdk();
          selected.run();
        }
      }
    } else if (e.key === "Escape") {
      closeSwitcher();
      document.getElementById("channel-modal")?.classList.add("is-hidden");
      document.getElementById("embed-modal")?.classList.add("is-hidden");
      if (state.player.qualityMenuOpen) {
        state.player.qualityMenuOpen = false;
        renderCinemaStage("home-stage-root", "home-stage-meta", "any");
        renderCinemaStage("live-stage-root", "live-stage-meta", "live");
      }
    }
  });

  // Channel Create Modal
  const openChModal = () => document.getElementById("channel-modal")?.classList.remove("is-hidden");
  const closeChModal = () => document.getElementById("channel-modal")?.classList.add("is-hidden");
  document.getElementById("rail-new-channel-btn")?.addEventListener("click", openChModal);
  document.getElementById("studio-new-channel-btn")?.addEventListener("click", openChModal);
  document.getElementById("channel-modal-close")?.addEventListener("click", closeChModal);
  document.getElementById("channel-modal-cancel")?.addEventListener("click", closeChModal);

  document.getElementById("channel-create-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const displayName = document.getElementById("ch-display-input").value.trim();
    const handle = document.getElementById("ch-handle-input").value.trim().toLowerCase();
    const ownerQuantId = document.getElementById("ch-owner-input").value.trim();
    const revShareBps = Number.parseInt(document.getElementById("ch-revshare-input").value, 10) || 7000;
    try {
      const res = await apiRequest("/v1/channels", {
        method: "POST",
        body: {
          display_name: displayName,
          handle,
          owner_quant_id: ownerQuantId,
          rev_share_bps: revShareBps,
        },
      });
      state.activeChannelId = res.json.channel.id;
      document.getElementById("ch-display-input").value = "";
      document.getElementById("ch-handle-input").value = "";
      closeChModal();
      showToast(`Channel @${res.json.channel.handle} created.`);
      await loadAllData();
    } catch (err) {
      showToast(err.message, true);
    }
  });

  // Embed Inspector Modal
  document.getElementById("embed-modal-close")?.addEventListener("click", () => {
    document.getElementById("embed-modal")?.classList.add("is-hidden");
  });
  for (const tab of document.querySelectorAll("[data-embed-consumer]")) {
    tab.addEventListener("click", () => {
      openEmbedInspector(state.embedInspect.vodId, tab.getAttribute("data-embed-consumer"));
    });
  }

  window.addEventListener("click", () => {
    if (state.player.qualityMenuOpen) {
      state.player.qualityMenuOpen = false;
      renderCinemaStage("home-stage-root", "home-stage-meta", "any");
      renderCinemaStage("live-stage-root", "live-stage-meta", "live");
    }
  });

  window.addEventListener("popstate", () => {
    syncRouteFromPath(false);
  });
}

function syncRouteFromPath(pushHistory = false) {
  const path = window.location.pathname;
  if (path === "/live") {
    setView("live", pushHistory);
  } else if (path === "/studio") {
    setView("studio", pushHistory);
  } else if (path.startsWith("/watch/")) {
    const id = decodeURIComponent(path.slice("/watch/".length));
    if (id) state.stageItem = { kind: "vod", id };
    setView("home", pushHistory);
  } else {
    setView("home", pushHistory);
  }
}

async function boot() {
  wireEvents();
  syncRouteFromPath(false);
  try {
    await loadAllData();
  } catch (err) {
    showToast(`Failed to connect to tube-pipeline: ${err.message}`, true);
  }
}

boot();
