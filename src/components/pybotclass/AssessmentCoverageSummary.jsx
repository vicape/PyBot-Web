import { getLang, t } from "../../i18n.js";

export default function AssessmentCoverageSummary({result}) {
  if (!result || result.scope === "unknown") {
    return <p className="auth-card__muted pbc-assessment-coverage">{t("pcAssessmentCoverageUnavailable")}</p>;
  }
  const format=new Intl.NumberFormat(getLang(),{maximumFractionDigits:2});
  const weighted=result.weighted;
  return <dl className="auth-card__muted pbc-assessment-coverage" style={{ margin:0, display:"flex", flexWrap:"wrap", gap:"0.5rem 1.5rem" }}>
    <div>
      <dt>{t("pcAssessmentCoverageTitle")}</dt>
      <dd style={{margin:0}}><strong>{result.evaluated}/{result.applicable} · {format.format(result.percent)}%</strong>{" "}
        {t(result.scope==="items"?"pcAssessmentCoverageItems":"pcAssessmentCoverageActivity")}</dd>
    </div>
    <div>
      <dt>{t("pcAssessmentCoverageWeighted")}</dt>
      <dd style={{margin:0}}><strong>{weighted.assessed
        ? `${format.format(weighted.earned_points)}/${format.format(weighted.possible_points)} ${t("pcAssessmentCoveragePoints")} · ${format.format(weighted.percent)}%`
        : t("pcAssessmentCoverageNoScores")}</strong></dd>
    </div>
  </dl>;
}
