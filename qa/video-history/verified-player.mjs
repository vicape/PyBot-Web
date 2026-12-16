import { readMediaCoverageSample } from "../../src/platform/videoCoverage.js";
import { coverageBatches } from "./session-coverage.mjs";

// Bound the memory cost for this fixture. Large/video-stream sources need a
// server-issued immutable asset URL, not a full-file browser download.
const LAB_MAX_BYTES = 16 * 1024 * 1024;
const ALLOWED_MIME = new Set(["video/mp4", "video/webm"]);

/** Bind playback and telemetry to the exact bytes of a small synthetic fixture.
 * A production caller must obtain this contract from a trusted source, never from its URL. */
export async function openVerifiedVideoFixture(blob, contract) {
  if (!(blob instanceof Blob) || !ALLOWED_MIME.has(blob.type) || blob.size < 1 || blob.size > LAB_MAX_BYTES ||
      typeof contract?.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(contract.sha256) ||
      typeof contract.revision !== "string" || !contract.revision ||
      !Number.isSafeInteger(contract.durationMs) || contract.durationMs < 1 ||
      !globalThis.crypto?.subtle) return null;
  const actual = [...new Uint8Array(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer()))]
    .map(byte => byte.toString(16).padStart(2,"0")).join("");
  if (actual !== contract.sha256) return null;

  const url = URL.createObjectURL(blob);
  const frozen = Object.freeze({ revision:contract.revision, durationMs:contract.durationMs });
  let active = true;
  return Object.freeze({
    url,
    revision: frozen.revision,
    batchesFor(media) {
      if (!active || media?.currentSrc !== url) return null;
      return coverageBatches(readMediaCoverageSample(media), frozen);
    },
    close() {
      if (!active) return;
      active = false;
      URL.revokeObjectURL(url);
    },
  });
}
