/**
 * LGPL-Only FFmpeg Codec & Build/CLI Flag Guard (ADR-023).
 *
 * Enforces:
 *   - Unmodified, dynamically linked (--enable-shared) FFmpeg only.
 *   - Rejects --enable-gpl, --enable-nonfree, --enable-version3 (when paired with GPL),
 *     static linking flags (--enable-static / -static), and GPL encoders/filters
 *     such as libx264, libx265, libxvid, libfdk_aac, libvidstab, yadif, delogo, frei0r.
 *   - Enforces strict allowlist for LGPL-compatible codecs (libopenh264, libvpx-vp9,
 *     libsvtav1, libaom-av1, h264_nvenc, h264_vaapi, h264_qsv, aac, libopus, libvorbis,
 *     flac, libmp3lame, copy) and HLS/DASH/CMAF flags.
 */

export const BANNED_FFMPEG_CONFIGURE_FLAGS = new Set([
  "--enable-gpl",
  "--enable-nonfree",
  "--enable-libx264",
  "--enable-libx265",
  "--enable-libxvid",
  "--enable-libfdk-aac",
  "--enable-libvidstab",
  "--enable-frei0r",
  "--enable-libcdio",
  "--enable-libsmbclient",
  "--enable-librubberband",
  "--enable-avisynth",
  "--enable-static",
  "--disable-shared",
]);

export const BANNED_GPL_CODECS = new Set([
  "libx264",
  "libx264rgb",
  "libx265",
  "libxvid",
  "libfdk_aac",
  "libfaac",
  "libvo_aacenc",
  "libutvideo",
]);

export const BANNED_GPL_FILTERS = new Set([
  "yadif",
  "bwdif_cuda",
  "delogo",
  "frei0r",
  "geq",
  "histeq",
  "interlace",
  "kerndeint",
  "mcdeint",
  "owdenoise",
  "perspective",
  "pp",
  "fspp",
  "uspp",
  "pullup",
  "rubberband",
  "super2xsai",
  "tinterlace",
  "vidstabdetect",
  "vidstabtransform",
]);

export const ALLOWED_VIDEO_CODECS = new Set([
  "libopenh264",
  "libvpx-vp9",
  "libsvtav1",
  "libaom-av1",
  "h264_nvenc",
  "h264_vaapi",
  "h264_qsv",
  "hevc_nvenc",
  "av1_nvenc",
  "copy",
]);

export const ALLOWED_AUDIO_CODECS = new Set([
  "aac",
  "libopus",
  "libvorbis",
  "libmp3lame",
  "flac",
  "copy",
]);

export const ALLOWED_OUTPUT_FORMATS = new Set([
  "hls",
  "dash",
  "mp4",
  "webm",
  "mpegts",
]);

export const ALLOWED_CLI_FLAGS = new Set([
  "-y",
  "-hide_banner",
  "-loglevel",
  "-i",
  "-c:v",
  "-vcodec",
  "-c:a",
  "-acodec",
  "-b:v",
  "-b:a",
  "-maxrate",
  "-bufsize",
  "-vf",
  "-s",
  "-r",
  "-g",
  "-keyint_min",
  "-sc_threshold",
  "-pix_fmt",
  "-profile:v",
  "-preset",
  "-movflags",
  "-f",
  "-hls_time",
  "-hls_playlist_type",
  "-hls_segment_type",
  "-hls_flags",
  "-hls_segment_filename",
  "-master_pl_name",
  "-var_stream_map",
  "-seg_duration",
  "-use_template",
  "-use_timeline",
  "-init_seg_name",
  "-media_seg_name",
  "-adaptation_sets",
  "-vn",
  "-an",
  "-sn",
  "-map",
  "-threads",
]);

export const DEFAULT_LGPL_LADDER = Object.freeze([
  { label: "1080p", width: 1920, height: 1080, video_bitrate_kbps: 4500, audio_bitrate_kbps: 128 },
  { label: "720p", width: 1280, height: 720, video_bitrate_kbps: 2400, audio_bitrate_kbps: 128 },
  { label: "480p", width: 854, height: 480, video_bitrate_kbps: 1100, audio_bitrate_kbps: 96 },
  { label: "360p", width: 640, height: 360, video_bitrate_kbps: 650, audio_bitrate_kbps: 96 },
  { label: "240p", width: 426, height: 240, video_bitrate_kbps: 350, audio_bitrate_kbps: 64 },
  { label: "144p", width: 256, height: 144, video_bitrate_kbps: 160, audio_bitrate_kbps: 48 },
]);

function extractFilterNames(vfExpr) {
  return String(vfExpr)
    .split(/[;,]/)
    .map((part) => part.trim().split("=")[0]?.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Validate FFmpeg build configure flags, codecs, filters, and CLI args against
 * the QuantOS ADR-023 LGPL-only dynamic-linking allowlist.
 */
export function validateFfmpegProfile(profile = {}) {
  const errors = [];

  const linkMode = profile.link_mode ?? "dynamic";
  if (linkMode !== "dynamic") {
    errors.push(`FFmpeg link_mode must be "dynamic" (received "${linkMode}")`);
  }

  const configureFlags = Array.isArray(profile.configure_flags) ? profile.configure_flags : ["--enable-shared"];
  for (const rawFlag of configureFlags) {
    const flag = String(rawFlag).trim().toLowerCase();
    if (!flag) continue;
    if (BANNED_FFMPEG_CONFIGURE_FLAGS.has(flag) || /--enable-gpl|--enable-nonfree|gpl/i.test(flag)) {
      errors.push(`Disallowed FFmpeg configure flag: "${rawFlag}"`);
    }
  }
  if (!configureFlags.some((f) => String(f).trim().toLowerCase() === "--enable-shared")) {
    errors.push('FFmpeg configure_flags must include "--enable-shared" (dynamic linking only)');
  }

  const videoCodec = String(profile.video_codec ?? "libopenh264").trim().toLowerCase();
  if (BANNED_GPL_CODECS.has(videoCodec)) {
    errors.push(`Disallowed GPL/nonfree video codec: "${videoCodec}"`);
  } else if (!ALLOWED_VIDEO_CODECS.has(videoCodec)) {
    errors.push(`Video codec "${videoCodec}" is not on the LGPL allowlist`);
  }

  const audioCodec = String(profile.audio_codec ?? "aac").trim().toLowerCase();
  if (BANNED_GPL_CODECS.has(audioCodec)) {
    errors.push(`Disallowed GPL/nonfree audio codec: "${audioCodec}"`);
  } else if (!ALLOWED_AUDIO_CODECS.has(audioCodec)) {
    errors.push(`Audio codec "${audioCodec}" is not on the LGPL allowlist`);
  }

  const outputFormat = String(profile.output_format ?? "hls").trim().toLowerCase();
  if (!ALLOWED_OUTPUT_FORMATS.has(outputFormat)) {
    errors.push(`Output format "${outputFormat}" is not on the allowlist`);
  }

  const cliArgs = Array.isArray(profile.cli_args) ? profile.cli_args : [];
  for (let i = 0; i < cliArgs.length; i += 1) {
    const token = String(cliArgs[i]).trim();
    const lower = token.toLowerCase();

    if (/--enable-gpl|--enable-nonfree|--enable-static|-static/i.test(lower)) {
      errors.push(`Disallowed GPL/static CLI token: "${token}"`);
      continue;
    }
    if (BANNED_GPL_CODECS.has(lower)) {
      errors.push(`Disallowed GPL/nonfree codec in CLI args: "${token}"`);
      continue;
    }

    if (token.startsWith("-")) {
      if (!ALLOWED_CLI_FLAGS.has(token)) {
        errors.push(`CLI flag "${token}" is not on the LGPL FFmpeg allowlist`);
        continue;
      }
      const nextVal = cliArgs[i + 1];
      if ((token === "-c:v" || token === "-vcodec") && nextVal !== undefined) {
        const vc = String(nextVal).trim().toLowerCase();
        if (BANNED_GPL_CODECS.has(vc) || !ALLOWED_VIDEO_CODECS.has(vc)) {
          errors.push(`Disallowed video codec in CLI args: "${nextVal}"`);
        }
      }
      if ((token === "-c:a" || token === "-acodec") && nextVal !== undefined) {
        const ac = String(nextVal).trim().toLowerCase();
        if (BANNED_GPL_CODECS.has(ac) || !ALLOWED_AUDIO_CODECS.has(ac)) {
          errors.push(`Disallowed audio codec in CLI args: "${nextVal}"`);
        }
      }
      if (token === "-vf" && nextVal !== undefined) {
        for (const filterName of extractFilterNames(nextVal)) {
          if (BANNED_GPL_FILTERS.has(filterName)) {
            errors.push(`Disallowed GPL filter in -vf: "${filterName}"`);
          }
        }
      }
      if (token === "-f" && nextVal !== undefined) {
        const fmt = String(nextVal).trim().toLowerCase();
        if (!ALLOWED_OUTPUT_FORMATS.has(fmt)) {
          errors.push(`Disallowed output format in -f: "${nextVal}"`);
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    sanitizedProfile: {
      license_mode: "LGPL_DYNAMIC_ONLY",
      link_mode: "dynamic",
      configure_flags: configureFlags.map(String),
      video_codec: videoCodec,
      audio_codec: audioCodec,
      output_format: outputFormat,
      cli_args: cliArgs.map(String),
    },
  };
}

export function assertValidFfmpegProfile(profile = {}) {
  const result = validateFfmpegProfile(profile);
  if (!result.ok) {
    const hasGpl = result.errors.some((e) => /gpl|libx264|libx265|libxvid|libfdk_aac|nonfree/i.test(e));
    const hasStatic = result.errors.some((e) => /static|enable-shared|link_mode/i.test(e));
    const code = hasGpl
      ? "FFMPEG_GPL_REJECTED"
      : hasStatic
        ? "FFMPEG_STATIC_LINK_REJECTED"
        : "FFMPEG_DISALLOWED_FLAG";
    throw Object.assign(new Error(`LGPL-only FFmpeg policy violation: ${result.errors.join("; ")}`), {
      status: 422,
      code,
      violations: result.errors,
    });
  }
  return result.sanitizedProfile;
}

export function buildAdaptiveFfmpegArgs({
  inputPath = "input.mp4",
  outputDir = "out",
  videoCodec = "libopenh264",
  audioCodec = "aac",
  outputFormat = "hls",
} = {}) {
  const cliArgs = [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    inputPath,
    "-c:v",
    videoCodec,
    "-c:a",
    audioCodec,
    "-movflags",
    "+faststart",
    "-f",
    outputFormat,
  ];
  if (outputFormat === "hls") {
    cliArgs.push(
      "-hls_time",
      "4",
      "-hls_playlist_type",
      "vod",
      "-hls_segment_type",
      "fmp4",
      "-master_pl_name",
      "master.m3u8",
      `${outputDir}/stream.m3u8`,
    );
  } else if (outputFormat === "dash") {
    cliArgs.push(
      "-seg_duration",
      "4",
      "-use_template",
      "1",
      "-use_timeline",
      "1",
      `${outputDir}/manifest.mpd`,
    );
  }
  const sanitized = assertValidFfmpegProfile({
    link_mode: "dynamic",
    configure_flags: ["--enable-shared", "--enable-libopenh264", "--enable-libvpx", "--enable-libopus"],
    video_codec: videoCodec,
    audio_codec: audioCodec,
    output_format: outputFormat,
    cli_args: cliArgs,
  });
  return {
    ...sanitized,
    ladder: DEFAULT_LGPL_LADDER,
  };
}
