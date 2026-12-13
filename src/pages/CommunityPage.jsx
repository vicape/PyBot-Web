import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import ContentMetaChips from "../components/pybotclass/content/ContentMetaChips.jsx";
import { IconAssign, IconCommunityEmpty, IconCopy, IconOpen, CompactContentIcon } from "../components/pybotclass/illustrations/ActionIcons.jsx";
import { UxIcon } from "../components/pybotclass/illustrations/UxIcons.jsx";
import PbcIcon from "../components/pybotclass/PbcIcon.jsx";
import PyBotClassLayout from "../components/pybotclass/layout/PyBotClassLayout.jsx";
import AdminMenuCatalog from "../components/admin/AdminMenuCatalog.jsx";
import { t } from "../i18n.js";
import { copyLearningContent } from "../platform/contentApi.js";
import { listTeacherCoursesForAssign } from "../platform/contentAssignApi.js";
import { listCommunityContents } from "../platform/contentShareApi.js";
import { fetchProfile } from "../platform/profileApi.js";
import { useRequireSession } from "../platform/useRequireSession.js";
import { isSupabaseConfigured } from "../supabaseClient.js";
import { isSuperAdmin } from "../platformRole.js";
import AssignLessonModal from "../components/content-editor/AssignLessonModal.jsx";

/**
 * Community = other teachers' shared material only.
 * Own-content management lives on /dashboard/content.
 */

export default function CommunityPage() {
  const navigate = useNavigate();
  const { user, loading: authLoading, profileError, supabase } = useRequireSession("/dashboard/community");
  const [rows, setRows] = useState([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [superAdmin, setSuperAdmin] = useState(false);
  const [canAssign, setCanAssign] = useState(false);
  const [assigning, setAssigning] = useState(null);
  const [copyBusyId, setCopyBusyId] = useState(null);
  const [feedback, setFeedback] = useState("");

  const signOut = useCallback(async () => {
    if (supabase) await supabase.auth.signOut();
    navigate("/login", { replace: true });
  }, [supabase, navigate]);

  const load = useCallback(
    async (term) => {
      setLoading(true);
      setErr("");
      const q = String(term || "").trim();
      const { rows: list, error } = await listCommunityContents({
        search: q,
        excludeOwnerId: user?.id,
      });
      setLoading(false);
      if (error) {
        setErr(error);
        setRows([]);
        return;
      }
      setRows(list || []);
    },
    [user?.id],
  );

  useEffect(() => {
    if (!user || !isSupabaseConfigured()) return;
    void (async () => {
      const [{ profile }, teacherCourses] = await Promise.all([
        fetchProfile(user.id),
        listTeacherCoursesForAssign(),
      ]);
      setSuperAdmin(isSuperAdmin(profile));
      setCanAssign((teacherCourses.rows || []).length > 0);
      await load("");
    })();
  }, [user, load]);

  const handleCopy = async (c) => {
    if (!c?.id || copyBusyId) return;
    setCopyBusyId(c.id);
    setErr("");
    const { content: copy, error } = await copyLearningContent(c.id);
    setCopyBusyId(null);
    if (error || !copy) {
      setErr(error || t("pcCopyFail"));
      return;
    }
    setFeedback(t("pcCopyOk"));
    navigate(`/dashboard/content/${copy.id}`);
  };

  if (authLoading) {
    return (
      <main className="dash-root dash-root--center" role="status">
        <p>{t("pcLoadingGeneric")}</p>
      </main>
    );
  }
  if (!user) return null;

  return (
    <PyBotClassLayout user={user} showAdmin={superAdmin} hideSearch onSignOut={() => void signOut()}>
      {profileError ? (
        <div className="pbc-alert pbc-alert--error" role="alert">
          {profileError}
        </div>
      ) : null}
      {err ? (
        <div className="pbc-alert pbc-alert--error" role="alert">
          {err}
        </div>
      ) : null}
      {feedback ? (
        <p className="pbc-feedback" role="status">
          {feedback}
        </p>
      ) : null}

      <div className="pbc-content-page">
      <header className="pbc-hero-block pbc-content-page__head">
        <div className="pbc-hero-block__identity">
          <span aria-hidden>
            <UxIcon name="community" size={48} />
          </span>
          <div className="pbc-hero-block__text">
            <h1 className="pbc-hero-block__title">{t("pcCommunity")}</h1>
            <p className="pbc-hero-block__subtitle">{t("pcCommunityExternalLead")}</p>
          </div>
        </div>
      </header>
        <AdminMenuCatalog isSuperAdmin={superAdmin} section="community">

      <form
        className="pbc-community-search"
        onSubmit={(e) => {
          e.preventDefault();
          void load(search);
        }}
        style={{ display: "flex", gap: 8, marginBottom: 20, flexWrap: "wrap", maxWidth: "100%" }}
      >
        <input
          className="pbc-input"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("pcCommunitySearchPlaceholder")}
          aria-label={t("pcCommunitySearchLabel")}
          style={{ minWidth: 0, flex: "1 1 160px", maxWidth: "100%" }}
        />
        <button type="submit" className="pbc-btn pbc-btn--primary">
          {t("pcCommunitySearchButton")}
        </button>
      </form>

      {loading ? (
        <p role="status">{t("pcLoadingGeneric")}</p>
      ) : rows.length === 0 ? (
        <div className="pbc-community-empty" role="status">
          <span className="pbc-community-empty__icon" aria-hidden>
            <IconCommunityEmpty />
          </span>
          <h2 className="pbc-community-empty__title">{t("pcCommunityEmptyTitle")}</h2>
          <p className="pbc-community-empty__desc">{t("pcCommunityEmptyExplore")}</p>
          <div className="pbc-community-empty__actions">
            <Link to="/dashboard/content" className="pbc-btn pbc-btn--primary">
              <span aria-hidden>
                <CompactContentIcon />
              </span>
              {t("pcGoToContent")}
            </Link>
          </div>
        </div>
      ) : (
        <div className="pbc-content-grid pbc-content-grid--library pbc-content-grid--community">
          {rows.map((c) => {
            const isLibrary = true;
            return (
            <article
              key={c.id}
              className="pbc-content-card pbc-content-card--library pbc-content-card--community"
              style={{ minWidth: 0 }}
            >
              <div className="pbc-content-card__body">
                <div className="pbc-content-card__top">
                  <div className="pbc-content-card__lead">
                    <span className="pbc-content-card__icon" aria-hidden>
                      <PbcIcon name="content" size={20} />
                    </span>
                    <div className="pbc-content-card__identity">
                      <h2 className="pbc-content-card__title">{c.title}</h2>
                      {c.description ? <p className="pbc-content-card__desc">{c.description}</p> : null}
                    </div>
                  </div>
                  <div className="pbc-content-card__header-right">
                    <span className="pbc-badge pbc-badge--blue pbc-badge--with-icon">{t("pcCommunity")}</span>
                  </div>
                </div>
                <ContentMetaChips
                  content={{
                    ...c,
                    based_on_name: c.original_owner_name,
                  }}
                  showAuthor
                />
              </div>
              <div className="pbc-content-card__actions-row pbc-content-card__direct-actions">
                <Link to={`/dashboard/community/${c.id}`} className="pbc-content-card__link">
                  <span aria-hidden>
                    {isLibrary ? <PbcIcon name="view" size={16} /> : <IconOpen size={16} />}
                  </span>
                  {t("pcRead")}
                </Link>
                <button
                  type="button"
                  className="pbc-btn pbc-btn--ghost pbc-btn--sm"
                  disabled={copyBusyId === c.id}
                  onClick={() => void handleCopy(c)}
                >
                  <span aria-hidden>
                    {isLibrary ? <PbcIcon name="duplicate" size={16} /> : <IconCopy size={16} />}
                  </span>
                  {copyBusyId === c.id ? t("pcCopying") : t("pcCreateCopy")}
                </button>
                {canAssign ? (
                  <button
                    type="button"
                    className="pbc-btn pbc-btn--ghost pbc-btn--sm"
                    onClick={() => setAssigning(c)}
                  >
                    <span aria-hidden>
                      {isLibrary ? <PbcIcon name="assignment" size={16} /> : <IconAssign size={16} />}
                    </span>
                    {t("pcAssignAsIs")}
                  </button>
                ) : null}
              </div>
            </article>
            );
          })}
        </div>
      )}

        </AdminMenuCatalog>
      <AssignLessonModal
        open={!!assigning}
        onClose={() => setAssigning(null)}
        sourceType="content"
        sourceId={assigning?.id}
        defaultTitle={assigning?.title}
        contentTitle={assigning?.title}
        contextLabel="contenido"
        copyBeforeAssign
      />
      </div>
    </PyBotClassLayout>
  );
}
