import { useState } from "react";
import { t } from "../../i18n.js";
import { readMediaCoverageSample, summarizeVideoCoverage } from "../../platform/videoCoverage.js";

/** Playback feedback is local to this mounted player. Existing engagement and
 * completion handlers remain independent, and no coverage is sent or saved. */
export default function AssignedVideoPlayer({
  onTimeUpdate, onPause, onEnded, onEmptied, ...videoProps
}) {
  const [percent, setPercent] = useState(null);
  function record(event, callback) {
    const sample = readMediaCoverageSample(event.currentTarget);
    const summary = summarizeVideoCoverage(sample);
    if (summary?.coveredSeconds > 0) {
      const ratio = summary.coveredSeconds / summary.durationSeconds;
      setPercent(Math.floor(ratio * 100));
    }
    callback?.(event);
  }
  return (
    <>
      <video
        {...videoProps}
        onTimeUpdate={(event) => record(event, onTimeUpdate)}
        onPause={(event) => record(event, onPause)}
        onEnded={(event) => record(event, onEnded)}
        onEmptied={(event) => {
          setPercent(null);
          onEmptied?.(event);
        }}
      />
      {percent !== null ? (
        <p className="auth-card__muted" style={{ margin: "0.25rem 0 0" }}>
          {t("pcVideoCoverageThisPlayback")}: {percent}%
        </p>
      ) : null}
    </>
  );
}
