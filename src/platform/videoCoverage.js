/**
 * Unique playable timeline coverage, independent of engagement, marking a
 * lesson completed, and its grade. Only combine samples from the same media
 * revision and learner; the caller owns persistence and that identity check.
 */
const MAX_COVERAGE_RANGES = 512;

export function readMediaCoverageSample(media) {
  if (!media || !Number.isFinite(media.duration) || media.duration <= 0) return null;
  const played = media.played;
  if (!played || !Number.isSafeInteger(played.length) || played.length < 0 ||
      played.length > MAX_COVERAGE_RANGES || typeof played.start !== "function" ||
      typeof played.end !== "function") return null;
  try {
    return {
      durationSeconds: media.duration,
      playedRanges: Array.from({length:played.length}, (_, i) => [played.start(i), played.end(i)]),
    };
  } catch {
    return null;
  }
}

/** Return null instead of zero if the player can't supply reliable coverage. */
export function summarizeVideoCoverage(sample, { thresholdRatio } = {}) {
  if (!sample || !Number.isFinite(sample.durationSeconds) || sample.durationSeconds <= 0 ||
      !Array.isArray(sample.playedRanges) || sample.playedRanges.length > MAX_COVERAGE_RANGES) return null;
  const { durationSeconds, playedRanges } = sample;
  const input = [];
  for (const range of playedRanges) {
    if (!Array.isArray(range) || range.length !== 2 ||
        !Number.isFinite(range[0]) || !Number.isFinite(range[1]) || range[0] > range[1]) return null;
    const start = Math.max(0, range[0]);
    const end = Math.min(durationSeconds, range[1]);
    if (end > start) input.push([start, end]);
  }
  input.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const coveredRanges = [];
  for (const range of input) {
    const last = coveredRanges[coveredRanges.length - 1];
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else coveredRanges.push(range);
  }
  const coveredSeconds = Math.min(durationSeconds, coveredRanges.reduce((total, [start, end]) => total + end - start, 0));
  const ratio = coveredSeconds / durationSeconds;
  return {
    durationSeconds,
    coveredSeconds,
    coveredRanges,
    coveragePercent: Math.round(ratio * 1000) / 10,
    reachesCoverageThreshold: Number.isFinite(thresholdRatio) && thresholdRatio > 0 && thresholdRatio <= 1 ? ratio >= thresholdRatio : null,
  };
}
