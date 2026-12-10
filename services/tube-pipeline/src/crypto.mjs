/**
 * Cryptographic helpers & exact integer money arithmetic (BigInt) for QuantTube.
 * Zero external dependencies — Node 24 built-in `node:crypto` only (ADR-011).
 */

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export function canonicalJson(value) {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(",")}}`;
}

export function sha256Hex(input) {
  return createHash("sha256").update(String(input)).digest("hex");
}

export function hmacSha256Hex(secret, input) {
  return createHmac("sha256", String(secret)).update(String(input)).digest("hex");
}

export function timingSafeHexEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length || a.length === 0 || a.length % 2 !== 0) return false;
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return timingSafeEqual(bufA, bufB);
}

export function generateStreamKey() {
  const token = randomBytes(24).toString("base64url");
  const rawKey = `qt_live_${token}`;
  return {
    rawKey,
    prefix: rawKey.slice(0, 14),
  };
}

export function assertPositiveInt(value, field = "amount") {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) {
    throw Object.assign(new Error(`${field} must be a positive safe integer`), {
      status: 400,
      code: "INVALID_INTEGER_AMOUNT",
    });
  }
  return value;
}

export function assertNonNegativeInt(value, field = "amount") {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw Object.assign(new Error(`${field} must be a non-negative safe integer`), {
      status: 400,
      code: "INVALID_INTEGER_AMOUNT",
    });
  }
  return value;
}

export function assertBasisPoints(value, field = "bps", max = 10_000) {
  assertNonNegativeInt(value, field);
  if (value > max) {
    throw Object.assign(new Error(`${field} must be <= ${max}`), {
      status: 400,
      code: "INVALID_BASIS_POINTS",
    });
  }
  return value;
}

export function splitCreatorRevenue(grossPaise, revShareBps) {
  assertNonNegativeInt(grossPaise, "gross_paise");
  assertBasisPoints(revShareBps, "rev_share_bps", 10_000);
  const gross = BigInt(grossPaise);
  const share = BigInt(revShareBps);
  const creatorEarning = (gross * share) / 10_000n;
  const platformFee = gross - creatorEarning;
  return {
    grossPaise,
    creatorEarningPaise: Number(creatorEarning),
    platformFeePaise: Number(platformFee),
  };
}

export function computeTdsSplit(creatorEarningPaise, tdsBps) {
  assertNonNegativeInt(creatorEarningPaise, "creator_earning_paise");
  assertBasisPoints(tdsBps, "tds_bps", 3_000);
  const gross = BigInt(creatorEarningPaise);
  const tds = (gross * BigInt(tdsBps)) / 10_000n;
  const net = gross - tds;
  return {
    creatorEarningPaise,
    tdsPaise: Number(tds),
    netPayoutPaise: Number(net),
  };
}
