import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import AssignLessonModal from "../components/content-editor/AssignLessonModal.jsx";
import ShareContentModal from "../components/content-editor/ShareContentModal.jsx";
import { ReadOnlyDoc } from "../components/content-editor/AssignedContentSnapshotViewer.jsx";
import LessonBlockNoteEditor from "../components/content-editor/LessonBlockNoteEditor.jsx";
import LessonDocIllustration from "../components/content-editor/LessonDocIllustration.jsx";
import {
  hasSavedLessonDocument,
  legacyBlocksToDocument,
  normalizeLessonDocument,
} from "../components/content-editor/legacyLessonDocument.js";
import PyBotClassLayout from "../components/pybotclass/layout/PyBotClassLayout.jsx";
import {
  getContent,
  getContentItem,
  getLesson,
  listLessonBlocks,
  listLessonItems,
  saveContentItemDocument,
  saveLessonDocument,
  updateContentItem,
  updateLesson,
} from "../platform/contentApi.js";
import { fetchProfile } from "../platform/profileApi.js";
import { useRequireSession } from "../platform/useRequireSession.js";
import { isSupabaseConfigured } from "../supabaseClient.js";
import { isSuperAdmin } from "../platformRole.js";
import { t } from "../i18n.js";

const TITLE_SAVE_MS = 1000;

function EyeIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="12" r="2.8" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}

function PencilIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M4 16.5V20h3.5L17.8 9.7l-3.5-3.5L4 16.5Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path
        d="M13.2 5.3l3.5 3.5 1.8-1.8a1.5 1.5 0 0 0 0-2.1l-1.4-1.4a1.5 1.5 0 0 0-2.1 0l-1.8 1.8Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M5 12.5l4.2 4.2L19 7" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function AssignIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <circle cx="9" cy="7" r="3.2" stroke="currentColor" strokeWidth="1.7" />
      <path d="M19 8v6M16 11h6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    </svg>
  );
}

function SaveStatus({ status, onRetry }) {
  if (status === "saving") {
    return (
      <span className="pbc-lesson-save" aria-live="polite">
        {t("pcSaving")}
      </span>
    );
  }
  if (status === "saved") {
    return (
      <span className="pbc-lesson-save pbc-lesson-save--ok" aria-live="polite">
        <CheckIcon />
        {t("pcSavedShort")}
      </span>
    );
  }
  if (status === "error") {
    return (
      <span className="pbc-lesson-save pbc-lesson-save--err" role="alert">
        {t("pcSaveFailShort")}
        <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm" onClick={onRetry}>
          {t("pcRetry")}
        </button>
      </span>
    );
  }
  return <span className="pbc-lesson-save" aria-live="polite" />;
}

export default function LessonEditorPage() {
  const { contentId, lessonId } = useParams();
  const navigate = useNavigate();
  const loginPath = `/dashboard/content/${contentId}/lessons/${lessonId}`;
  const { user, loading: authLoading, profileError, supabase } = useRequireSession(loginPath);

  const [content, setContent] = useState(null);
  const [lesson, setLesson] = useState(null);
  const [editingItem, setEditingItem] = useState(null);
  const [lessonResources, setLessonResources] = useState([]);
  const [showLessonDocument, setShowLessonDocument] = useState(false);
  const [editorSeed, setEditorSeed] = useState(null);
  const [title, setTitle] = useState("");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [superAdmin, setSuperAdmin] = useState(false);
  const [preview, setPreview] = useState(false);
  const [saveStatus, setSaveStatus] = useState("idle");
  const [assignOpen, setAssignOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [assignTarget, setAssignTarget] = useState(null);

  const editorRef = useRef(null);
  const titleInputRef = useRef(null);
  const titleTimerRef = useRef(null);
  const titleDirtyRef = useRef(false);
  const lastSavedTitleRef = useRef("");
  const titleValueRef = useRef("");
  titleValueRef.current = title;

  useEffect(() => {
    const onAssignBlock = (event) => {
      const detail = event.detail || {};
      setAssignTarget({
        sourceType: detail.sourceType,
        sourceId: lessonId,
        blockId: detail.blockId,
        blockProps: detail.blockProps,
        defaultTitle: detail.blockProps?.title || detail.sourceType,
        contextLabel: detail.sourceType === "task" ? "tarea" : "ejercicio",
      });
      setAssignOpen(true);
    };
    window.addEventListener("pbc-assign-source", onAssignBlock);
    return () => window.removeEventListener("pbc-assign-source", onAssignBlock);
  }, [lessonId]);

  const signOut = useCallback(async () => {
    if (supabase) await supabase.auth.signOut();
    navigate("/login", { replace: true });
  }, [supabase, navigate]);

  const persistTitle = useCallback(
    async (nextTitle) => {
      const trimmed = String(nextTitle ?? "").trim();
      if (!trimmed || trimmed === lastSavedTitleRef.current) {
        titleDirtyRef.current = false;
        return true;
      }
      const { error } = editingItem
        ? await updateContentItem(lessonId, { title: trimmed })
        : await updateLesson(lessonId, { title: trimmed });
      if (error) {
        setSaveStatus("error");
        return false;
      }
      lastSavedTitleRef.current = trimmed;
      titleDirtyRef.current = false;
      if (editingItem) {
        setEditingItem((prev) => (prev ? { ...prev, title: trimmed } : prev));
      } else {
        setLesson((prev) => (prev ? { ...prev, title: trimmed } : prev));
      }
      return true;
    },
    [lessonId, editingItem],
  );

  const load = useCallback(async () => {
    if (!user || !contentId || !lessonId) return;
    setLoading(true);
    setErr("");
    setPreview(false);
    setEditorSeed(null);
    setEditingItem(null);
    setLessonResources([]);
    setShowLessonDocument(false);

    const [{ content: c, error: cErr }, { profile }] = await Promise.all([
      getContent(contentId),
      fetchProfile(user.id),
    ]);

    setSuperAdmin(isSuperAdmin(profile));

    if (cErr || !c) {
      setErr(cErr || "Contenido no encontrado.");
      setLoading(false);
      return;
    }

    if (c.owner_id !== user.id) {
      navigate(`/dashboard/community/${contentId}`, { replace: true });
      return;
    }

    // Resolve as Lesson container or as content_items leaf (same URL param).
    const { lesson: l, error: lErr } = await getLesson(lessonId);
    if (!lErr && l && l.content_units?.content_id === contentId) {
      let documentJson = l.document_json;
      let hasLessonText = hasSavedLessonDocument(documentJson);
      let documentVersion = l.document_version ?? 1;
      const resourcesRequest = listLessonItems(lessonId);

      if (!hasSavedLessonDocument(documentJson)) {
        const { rows } = await listLessonBlocks(lessonId);
        if (rows.length > 0) {
          documentJson = legacyBlocksToDocument(rows);
          hasLessonText = hasSavedLessonDocument(documentJson);
          const { lesson: saved, error: saveErr } = await saveLessonDocument(
            lessonId,
            documentJson,
            documentVersion,
          );
          if (saveErr) {
            setErr("Se pudo abrir el contenido anterior, pero no se guardó el documento nuevo.");
          } else if (saved) {
            documentVersion = saved.document_version;
            l.document_version = saved.document_version;
            l.document_json = saved.document_json;
          }
        } else {
          documentJson = normalizeLessonDocument(null);
        }
      }

      const { rows, error: resourceError } = await resourcesRequest;
      if (resourceError) setErr(t("pcContentOpenFail"));
      const resources = rows ?? [];
      setLessonResources(resources);
      setShowLessonDocument(hasLessonText || resources.length === 0);
      setContent(c);
      setLesson(l);
      setTitle(l.title || "");
      lastSavedTitleRef.current = l.title || "";
      titleDirtyRef.current = false;
      setEditorSeed({
        lessonId,
        document: JSON.parse(JSON.stringify(normalizeLessonDocument(documentJson))),
        documentVersion,
      });
      setLoading(false);
      return;
    }

    const { item, error: itemErr } = await getContentItem(lessonId);
    if (itemErr || !item || item.content_lessons?.content_units?.content_id !== contentId) {
      setErr(lErr || itemErr || "Lección no encontrada.");
      setLoading(false);
      return;
    }

    const documentJson = item.content?.document_json ?? null;
    const documentVersion = item.content?.document_version ?? 1;
    setContent(c);
    setLesson(null);
    setEditingItem(item);
    setTitle(item.title || "");
    lastSavedTitleRef.current = item.title || "";
    titleDirtyRef.current = false;
    setEditorSeed({
      lessonId: item.id,
      document: JSON.parse(JSON.stringify(normalizeLessonDocument(documentJson))),
      documentVersion,
      isItem: true,
    });
    setLoading(false);
  }, [user, contentId, lessonId, navigate]);

  useEffect(() => {
    if (!isSupabaseConfigured()) {
      navigate("/dashboard", { replace: true });
      return;
    }
    if (!authLoading && user) void load();
  }, [authLoading, user, load, navigate]);

  useEffect(() => {
    return () => {
      if (titleTimerRef.current) clearTimeout(titleTimerRef.current);
      if (titleDirtyRef.current) {
        void persistTitle(titleValueRef.current);
      }
    };
  }, [lessonId, persistTitle]);

  const onTitleChange = (value) => {
    setTitle(value);
    titleDirtyRef.current = true;
    if (titleTimerRef.current) clearTimeout(titleTimerRef.current);
    titleTimerRef.current = setTimeout(() => {
      void persistTitle(value);
    }, TITLE_SAVE_MS);
  };

  const retrySave = () => {
    void persistTitle(title);
    void editorRef.current?.flush();
  };

  if (authLoading || loading) {
    return (
      <main className="dash-root dash-root--center" role="status">
        <p>{t("pcLoadingGeneric")}</p>
      </main>
    );
  }
  if (!user || !content || (!lesson && !editingItem)) return null;

  const unit = lesson?.content_units || editingItem?.content_lessons?.content_units;
  const unitPosition = Number.isFinite(unit?.position) ? unit.position + 1 : null;
  const unitId = lesson?.unit_id || editingItem?.content_lessons?.unit_id || unit?.id;
  const unitHref = `/dashboard/content/${contentId}${unitId ? `?unit=${encodeURIComponent(unitId)}` : ""}`;
  const unitLabel = unit
    ? `${unitPosition ? t("pcUnitLabeled").replace("{n}", String(unitPosition)) : t("pcUnitFallback")} · ${unit.title || t("pcUntitled")}`
    : t("pcUnitFallback");
  const displayTitle = title || lesson?.title || editingItem?.title || "";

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

      <div className="pbc-lesson-page">
        <nav className="pbc-content-breadcrumb" aria-label={t("pcRoute")}>
          <Link to="/dashboard/content">{t("pcMyContent")}</Link>
          <span aria-hidden> › </span>
          <Link to={`/dashboard/content/${contentId}`}>{content.title}</Link>
          <span aria-hidden> › </span>
          {unitId ? <Link to={unitHref}>{unitLabel}</Link> : <span>{unitLabel}</span>}
          <span aria-hidden> › </span>
          <span>{displayTitle}</span>
        </nav>

        <header className="pbc-lesson-hero">
          <div className="pbc-lesson-hero__left">
            <LessonDocIllustration />
            <div className="pbc-lesson-hero__copy">
              <div className="pbc-lesson-hero__title-row">
                <label className="pbc-visually-hidden" htmlFor="lesson-title-input">
                  {t("pcLessonTitle")}
                </label>
                <input
                  id="lesson-title-input"
                  ref={titleInputRef}
                  className="pbc-lesson-title-input"
                  value={title}
                  onChange={(event) => onTitleChange(event.target.value)}
                  onBlur={() => void persistTitle(title)}
                  disabled={preview}
                />
                {!preview ? (
                  <button
                    type="button"
                    className="pbc-lesson-hero__pencil"
                    title={t("pcEditTitle")}
                    aria-label={t("pcEditTitle")}
                    onClick={() => titleInputRef.current?.focus()}
                  >
                    <PencilIcon />
                  </button>
                ) : null}
              </div>
              <p className="pbc-lesson-hero__subtitle">
                {content.title} · {unitLabel}
              </p>
              <Link to={unitHref} className="pbc-lesson-hero__back">
                {t(unitId ? "pcPathBackUnit" : "pcBackToContent")}
              </Link>
            </div>
          </div>

          <div className="pbc-lesson-hero__right">
            <SaveStatus status={saveStatus} onRetry={retrySave} />
            <button
              type="button"
              className="pbc-btn pbc-btn--ghost"
              onClick={() => setShareOpen(true)}
              disabled={preview}
            >
              {t("pcShare")}
            </button>
            <button
              type="button"
              className="pbc-btn pbc-btn--primary"
              onClick={() => {
                setAssignTarget(null);
                setAssignOpen(true);
              }}
              disabled={preview || Boolean(editingItem)}
            >
              <AssignIcon />
              {t("pcAssign")}
            </button>
            <button
              type="button"
              className="pbc-btn pbc-btn--ghost"
              onClick={() => setPreview((value) => !value)}
              aria-pressed={preview}
            >
              <EyeIcon />
              {preview ? t("pcContinueEditing") : t("pcPreview")}
            </button>
          </div>
        </header>

        {lessonResources.length > 0 && !editingItem ? (
          <section className="pbc-content-level-section" aria-label={t("pcPathMaterials")}>
            <h2>{t("pcPathMaterials")}</h2>
            {lessonResources.map((item) => {
              const body = item.content?.body || item.content?.instructions || item.content?.prompt;
              return (
                <article key={item.id} className="pbc-panel-card" style={{ marginBlock: "0.75rem", padding: "1rem", minWidth: 0 }}>
                  <div className="pbc-content-reader__header-row">
                    <h3 style={{ margin: 0, overflowWrap: "anywhere" }}>{item.title || t("pcUntitled")}</h3>
                    <span className="pbc-type-badge">{t(`pcItemType_${item.type || "material"}`)}</span>
                    {!preview ? (
                      <Link to={`/dashboard/content/${contentId}/lessons/${item.id}`} className="pbc-btn pbc-btn--ghost pbc-btn--sm"
                        aria-label={`${t("pcEdit")}: ${item.title || t("pcUntitled")}`}>{t("pcEdit")}</Link>
                    ) : null}
                  </div>
                  {hasSavedLessonDocument(item.content?.document_json) ? (
                    <ReadOnlyDoc docKey={item.id} initialContent={item.content.document_json} />
                  ) : typeof body === "string" && body.trim() ? (
                    <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{body}</p>
                  ) : null}
                </article>
              );
            })}
            {!preview && !showLessonDocument ? (
              <button type="button" className="pbc-btn pbc-btn--ghost" onClick={() => setShowLessonDocument(true)}>
                {t("pcWriteContent")}
              </button>
            ) : null}
          </section>
        ) : null}

        {editorSeed && editorSeed.lessonId === lessonId && (editingItem || showLessonDocument) ? (
          <LessonBlockNoteEditor
            key={lessonId}
            ref={editorRef}
            lessonId={lessonId}
            contentId={contentId}
            initialContent={editorSeed.document}
            documentVersion={editorSeed.documentVersion}
            preview={preview}
            onStatusChange={setSaveStatus}
            saveTarget={editingItem ? "item" : "lesson"}
          />
        ) : null}
      </div>

      <ShareContentModal
        open={shareOpen}
        content={content}
        onClose={() => setShareOpen(false)}
        onSaved={(saved) => setContent((c) => ({ ...c, ...saved }))}
      />
      <AssignLessonModal
        open={assignOpen}
        onClose={() => {
          setAssignOpen(false);
          setAssignTarget(null);
        }}
        sourceType={assignTarget?.sourceType || "lesson"}
        sourceId={assignTarget?.sourceId || lessonId}
        lessonId={lessonId}
        lessonTitle={displayTitle}
        contentTitle={content.title}
        defaultTitle={assignTarget?.defaultTitle || displayTitle}
        contextLabel={assignTarget?.contextLabel || "lección"}
        blockId={assignTarget?.blockId}
        blockProps={assignTarget?.blockProps}
      />
    </PyBotClassLayout>
  );
}
