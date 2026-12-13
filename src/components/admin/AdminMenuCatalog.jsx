import { lazy, Suspense, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { t } from "../../i18n.js";

const AcademicPanel = lazy(() => import("./SuperAdminAcademicReadPanel.jsx"));
const AccountPicker = lazy(() => import("./AdminUserCoursesPanel.jsx").then((m) => ({ default: m.AccountPicker })));

const catalogSections = {
  contents: { title: "pcCatalogContents", active: "pcMyContent", path: "/dashboard/content?catalog=all" },
  rubrics: { title: "pcCatalogRubrics", active: "pcMyRubrics", path: "/dashboard/rubrics?catalog=all" },
  community: { title: "pcCatalogCommunity", active: "pcCatalogRegular", path: "/dashboard/community?catalog=all" },
  institutions: { title: "pcCatalogInstitutions", active: "pcCatalogRegular", path: "/dashboard?tab=schools&catalog=all" },
};

export function AdminMenuShortcuts() {
  return (
    <section className="pbc-courses-toolbar" aria-labelledby="pbc-admin-catalog-shortcuts">
      <h2 className="pbc-section-head__title" id="pbc-admin-catalog-shortcuts">{t("pcCatalogShortcuts")}</h2>
      <div className="pbc-filter-tabs">
        <Link className="pbc-filter-tab" to="/dashboard/classes?view=courses&catalog=all">{t("pcAllCoursesCatalog")}</Link>
        {Object.values(catalogSections).map(({ title, path }) => (
          <Link key={title} className="pbc-filter-tab" to={path}>{t(title)}</Link>
        ))}
      </div>
    </section>
  );
}

export default function AdminMenuCatalog({ isSuperAdmin, section, children }) {
  const [params, setParams] = useSearchParams();
  const [mode, setMode] = useState("visitor");
  const [author, setAuthor] = useState(null);
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  // Never open privileged components or send their queries from personal views or normal accounts.
  if (isSuperAdmin !== true || !Object.hasOwn(catalogSections, section)) return children;

  const config = catalogSections[section];
  const option = params.get("catalog");
  const selected = option === "all" || option === "author" ? option : "regular";
  const select = (value) => {
    if (value === "author") {
      setAuthor(null);
      setInput("");
      setQuery("");
    }
    const next = new URLSearchParams(params);
    if (value === "regular") next.delete("catalog");
    else next.set("catalog", value);
    setParams(next, { preventScrollReset: true });
  };

  return (
    <>
      <div className="pbc-courses-toolbar">
        <div className="pbc-filter-tabs" role="group" aria-label={t("pcCatalogView")}>
          {[
            ["regular", t(config.active)],
            ["all", t(config.title)],
            ["author", t("pcCatalogByAuthor")],
          ].map(([id, label]) => (
            <button
              type="button"
              key={id}
              aria-pressed={selected === id}
              className={`pbc-filter-tab${selected === id ? " pbc-filter-tab--active" : ""}`}
              onClick={() => select(id)}
            >{label}</button>
          ))}
        </div>
      </div>
      {selected === "regular" ? children : (
        <Suspense fallback={<p role="status">{t("pcLoading")}</p>}>
          {selected === "author" && !author ? (
            <>
              <form className="pbc-courses-toolbar" onSubmit={(e) => { e.preventDefault(); setQuery(input.trim()); }}>
                <label>
                  {t("pcCatalogFindAuthor")}{" "}
                  <input className="pbc-input" value={input} onChange={(e) => setInput(e.target.value)} maxLength={120} />
                </label>
                <button className="pbc-btn pbc-btn--ghost" type="submit">{t("pcCommunitySearchButton")}</button>
              </form>
              <AccountPicker key={query} query={query} choose={setAuthor} />
            </>
          ) : (
            <>
              {selected === "author" ? (
                <div className="pbc-courses-toolbar">
                  <strong>{author.display_name || t("pcCourseAuthorUnavailable")}</strong>
                  <button className="pbc-btn pbc-btn--ghost" type="button" onClick={() => setAuthor(null)}>{t("pcCatalogChangeAuthor")}</button>
                </div>
              ) : null}
              <AcademicPanel section={section} mode={mode} onMode={setMode}
                catalogTitle={t(config.title)} authorId={selected === "author" ? author.id : null} />
            </>
          )}
        </Suspense>
      )}
    </>
  );
}
