import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import AssignedContentSnapshotViewer from "../components/content-editor/AssignedContentSnapshotViewer.jsx";
import PyBotClassLayout from "../components/pybotclass/layout/PyBotClassLayout.jsx";
import { buildContentSnapshot } from "../platform/contentAssignApi.js";
import { getContent } from "../platform/contentApi.js";
import { useRequireSession } from "../platform/useRequireSession.js";
import { isSupabaseConfigured } from "../supabaseClient.js";
import { t } from "../i18n.js";

export default function ContentPreviewPage() {
  const { contentId } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const editorUrl = `/dashboard/content/${contentId}`;
  const unit = params.get("unit");
  const returnUrl = unit ? `${editorUrl}?unit=${encodeURIComponent(unit)}` :
    params.get("structure") === "all" ? `${editorUrl}?structure=all` : editorUrl;
  const { user, loading: authLoading, supabase } = useRequireSession(`${editorUrl}/preview`);
  const [request, setRequest] = useState(0);
  const [result, setResult] = useState(null);
  const ownerId = user?.id;

  useEffect(() => {
    if (!isSupabaseConfigured()) { navigate("/dashboard", { replace: true }); return; }
    if (!ownerId || !contentId) return;
    let cancelled = false;
    const publish = (value) => {
      if (!cancelled) setResult({ contentId, ownerId, request, ...value });
    };
    void (async () => {
      try {
        const { content, error } = await getContent(contentId);
        if (cancelled) return;
        if (error || !content || content.owner_id !== ownerId) {
          publish({ error: true });
          return;
        }
        const { snapshot, error: previewError } = await buildContentSnapshot({
          sourceType: "content", sourceId: contentId, strictRead: true,
        });
        if (previewError || !snapshot) publish({ error: true });
        else publish({ snapshot });
      } catch {
        publish({ error: true });
      }
    })();
    return () => { cancelled = true; };
  }, [contentId, ownerId, request, navigate]);

  if (authLoading) return <main className="dash-root dash-root--center" role="status">{t("pcLoadingGeneric")}</main>;
  if (!user) return null;
  const current = result?.contentId === contentId && result.ownerId === ownerId && result.request === request ? result : null;
  const snapshot = current?.snapshot;

  return (
    <PyBotClassLayout user={user} hideSearch onSignOut={async () => {
      if (supabase) await supabase.auth.signOut();
      navigate("/login", { replace: true });
    }}>
      <main className="pbc-content-editor">
        <header className="pbc-content-path">
          <Link to={returnUrl} className="pbc-btn pbc-btn--ghost pbc-content-path__back">{t("pcContinueEditing")}</Link>
          <h1 className="pbc-hero-block__title">{t("pcPreview")}{snapshot?.title ? ` · ${snapshot.title}` : ""}</h1>
          <p className="pbc-content-path__parents">{t("pcReadOnlyShared")}</p>
        </header>
        {!current ? <p role="status">{t("pcLoadingGeneric")}</p> : current.error ? (
          <div className="pbc-alert pbc-alert--error" role="alert">
            <p>{t("pcContentOpenFail")}</p>
            <button type="button" className="pbc-btn pbc-btn--ghost" onClick={() => setRequest((value) => value + 1)}>{t("pcRetry")}</button>
          </div>
        ) : <AssignedContentSnapshotViewer key={snapshot.sourceId} snapshot={snapshot} />}
      </main>
    </PyBotClassLayout>
  );
}
