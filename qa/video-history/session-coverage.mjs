import { summarizeVideoCoverage } from "../../src/platform/videoCoverage.js";

const MAX_BATCH_SIZE = 128;
const MAX_DURATION_MS = 86_400_000;

/** Conservative conversion: only whole milliseconds inside genuine played ranges. */
export function coverageBatches(sample, contract) {
  if (typeof contract?.revision !== "string" || !Number.isSafeInteger(contract.durationMs) ||
      contract.durationMs < 1 || contract.durationMs > MAX_DURATION_MS ||
      !Number.isFinite(sample?.durationSeconds) || Math.abs(sample.durationSeconds * 1000 - contract.durationMs) > 250) return null;
  const measured = summarizeVideoCoverage(sample);
  if (!measured) return null;
  const intervals = measured.coveredRanges.map(([start, end]) => [
    Math.max(0, Math.ceil(start * 1000)), Math.min(contract.durationMs, Math.floor(end * 1000)),
  ]).filter(([start, end]) => start < end);
  if (!intervals.length) return [];
  const batches = [];
  for (let i=0;i<intervals.length;i+=MAX_BATCH_SIZE) batches.push(intervals.slice(i,i+MAX_BATCH_SIZE));
  return batches;
}

/** Lab only: caller keeps the remainder in memory while the same context is active. */
export async function flushVideoHistoryBatches(batches, expectedRevision, readActiveRevision, send) {
  let saved = 0;
  for (const packet of batches || []) {
    if (readActiveRevision() !== expectedRevision) return { sent:saved, pending:[], state:"discarded" };
    let reply;
    try {
      reply = await send(packet, expectedRevision);
    } catch {
      if (readActiveRevision() !== expectedRevision) return { sent:saved, pending:[], state:"discarded" };
      return { sent:saved, pending:batches.slice(saved), state:"offline" };
    }
    if (reply?.ok === false && reply.error === "revision_mismatch") {
      return { sent:saved, pending:[], state:"discarded" };
    }
    if (reply?.ok !== true || reply.revision !== expectedRevision) {
      return { sent:saved, pending:[], state:"not_saved" };
    }
    saved++;
  }
  return { sent:saved, pending:[], state:"saved" };
}
