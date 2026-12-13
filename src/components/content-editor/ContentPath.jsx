import { useEffect, useId, useRef } from "react";
import { t } from "../../i18n.js";
import "../../styles/content-path.css";

export function useContentHeading(location) {
  const ref = useRef(null);
  const previous = useRef(location);
  useEffect(() => {
    if (previous.current !== location) {
      ref.current?.focus({ preventScroll: true });
      const top = ref.current?.closest(".pbc-content-path, .pbc-content-reader__header, .pbc-content-reader__overview-head") || ref.current;
      top?.scrollIntoView({ block: "start" });
    }
    previous.current = location;
  }, [location]);
  return ref;
}

export function ContentPath({ title, parents = [], onBack, backLabel, headingRef }) {
  return (
    <header className="pbc-content-path">
      {onBack ? (
        <button type="button" className="pbc-btn pbc-btn--ghost pbc-content-path__back" onClick={onBack}>
          <span aria-hidden="true">←</span> {backLabel}
        </button>
      ) : null}
      {parents.length ? (
        <p className="pbc-content-path__parents">{parents.filter(Boolean).join(" / ")}</p>
      ) : null}
      <h2 className="pbc-content-path__heading" tabIndex={-1} ref={headingRef}>{title}</h2>
    </header>
  );
}

export function ContentOpenRow({ title, description, onOpen, meta }) {
  const summaryId = useId();
  const described = Boolean(description || meta);
  return (
    <button type="button" className="pbc-content-open-row" onClick={onOpen}
      aria-label={title} aria-describedby={described ? summaryId : undefined}>
      <span><strong>{title}</strong>
        {described ? <span id={summaryId}>{description ? <small>{description}</small> : null}{meta}</span> : null}
      </span>
      <span className="pbc-content-open-row__cue" aria-hidden="true">{t("pcOpen")} <span>›</span></span>
    </button>
  );
}
