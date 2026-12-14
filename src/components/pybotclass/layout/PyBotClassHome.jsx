import { t } from "../../../i18n.js";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { countryNameByCode } from "../../../data/countries.js";
import {
  canUseTeacherCapabilities,
  wantsTeacherExperience,
} from "../../../orgRole.js";
import { computeAccountRoleBadges, computeQuickSummary } from "../../../platform/accountRoles.js";
import { normalizeCourseRole } from "../../../platform/courseRole.js";
import { connectGoogleClassroom } from "../../../platform/googleOAuth.js";
import { getStoredGoogleRefreshToken } from "../../../platform/profileApi.js";
import {
  buildTeacherAttentionItems,
  resolveClassesView,
} from "../../../platform/uxIaHelpers.js";
import { CompactJoinIcon } from "../illustrations/ActionIcons.jsx";
import EmptyCoursesIllustration from "../illustrations/EmptyCoursesIllustration.jsx";
import { GoogleClassroomIcon } from "../illustrations/SidebarIcons.jsx";
import PbcIcon from "../PbcIcon.jsx";
import { UxIcon } from "../illustrations/UxIcons.jsx";
import RoleBadges from "./RoleBadges.jsx";
import StudentHomeOverview from "./StudentHomeOverview.jsx";
import { AdminMenuShortcuts } from "../../admin/AdminMenuCatalog.jsx";

const SuperAdminCourseCatalog = lazy(() => import("../../admin/SuperAdminAcademicReadPanel.jsx"));
const AdminUserCourses = lazy(() => import("../../admin/AdminUserCoursesPanel.jsx"));

const ROLE_BADGE = {
  teacher: { label: t("pcTeacher"), variant: "purple" },
  student: { label: t("pcStudent"), variant: "teal" },
};

const INSTITUTIONS_HREF = "/dashboard?tab=schools";

function IconPeople() {
  return <PbcIcon name="management" size={18} />;
}

function IconClipboard() {
  return <PbcIcon name="assignment" size={18} />;
}

function IconGrade() {
  return <PbcIcon name="toGrade" size={18} />;
}

function IconCourseCompact() {
  return <PbcIcon name="course" size={20} />;
}

function CompactCreateIcon() {
  return <PbcIcon name="create" size={18} />;
}

function CompactContentIcon() {
  return <PbcIcon name="content" size={20} />;
}

function AiDraftsHomeLink() {
  if (import.meta.env.VITE_PYCLASS_AI_DRAFTS !== "true") return null;

  return (
    <Link to="/dashboard/ai-drafts" className="pbc-btn pbc-btn--ghost">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"
        aria-hidden="true" focusable="false">
        <path d="M10 3l1.9 5.1L17 10l-5.1 1.9L10 17l-1.9-5.1L3 10l5.1-1.9L10 3Z" />
        <path d="M18 13v6m-3-3h6M19 3v4m-2-2h4" />
      </svg>
      Borradores de IA
    </Link>
  );
}

function CompactIdeIcon() {
  return <PbcIcon name="ide" size={18} />;
}

function emptyCoursesDesc({ canTeach, wantsTeacher }) {
  if (canTeach) return t("pcNoCoursesStaffDesc");
  if (wantsTeacher) return t("pcNoCoursesPersonalDesc");
  return t("pcNoCoursesStudentDesc");
}

export function CourseCards({
  filtered,
  canTeach,
  wantsTeacher,
  onCreateCourse,
  onJoinCourse,
  variant = "courses",
  readOnly = false,
  onPreviewCourse,
}) {
  const isCoursesVariant = variant === "courses";

  if (filtered.length === 0) {
    return (
      <div className="pbc-empty-state">
        <span className="pbc-empty-state__illus" aria-hidden>
          <EmptyCoursesIllustration />
        </span>
        <h3 className="pbc-empty-state__title">{t("pcNoCoursesYet")}</h3>
        <p className="pbc-empty-state__desc">
          {emptyCoursesDesc({ canTeach, wantsTeacher })}
        </p>
        {!readOnly ? <div className="pbc-empty-state__actions">
          <button type="button" className="pbc-btn pbc-btn--primary" onClick={onCreateCourse}>
            <span aria-hidden>
              <CompactCreateIcon />
            </span>
            {t("pcCreateCourse")}
          </button>
          <button type="button" className="pbc-btn pbc-btn--ghost" onClick={onJoinCourse}>
            <span aria-hidden>
              <CompactJoinIcon />
            </span>
            {t("pcJoinCourse")}
          </button>
          <a href="/" className="pbc-btn pbc-btn--ghost">
            <span aria-hidden>
              <CompactIdeIcon />
            </span>
            {t("pcOpenIde")}
          </a>
        </div> : null}
      </div>
    );
  }

  return (
    <div
      className={
        isCoursesVariant
          ? "pbc-content-grid pbc-content-grid--library"
          : "pbc-course-grid"
      }
    >
      {filtered.map((c) => {
        const role = normalizeCourseRole(c.my_course_role);
        const rb = role ? ROLE_BADGE[role] : null;
        const iconTone =
          role === "teacher" ? "teacher" : role === "student" ? "student" : "neutral";
        const isTeacher = role === "teacher";
        const orgLabel =
          c.org_name || (c.org_id ? t("pcInstitution") : t("pcPersonalCourse"));
        const studentCount = Number(c.student_count) || 0;
        const activityCount = Number(c.activity_count) || 0;
        const pendingGradeCount = Number(c.pending_grade_count) || 0;
        const hasClassroom = Boolean(c.classroom_course_id);
        const showStudentActivity =
          !isTeacher && c.activity_count != null && c.activity_count !== "";

        if (isCoursesVariant) {
          return (
            <article
              key={c.course_id}
              className="pbc-content-card pbc-content-card--library"
              style={{ minWidth: 0 }}
            >
              <div className="pbc-content-card__body">
                <div className="pbc-content-card__top">
                  <div className="pbc-content-card__lead">
                    <span className="pbc-content-card__icon" aria-hidden>
                      <IconCourseCompact />
                    </span>
                    <div className="pbc-content-card__identity">
                      <p className="pbc-content-card__title">{c.course_title}</p>
                      <p className="pbc-content-card__desc">{orgLabel}</p>
                    </div>
                  </div>
                  {rb ? (
                    <div className="pbc-content-card__header-right">
                      <span className={`pbc-badge pbc-badge--${rb.variant}`}>
                        {rb.label}
                      </span>
                    </div>
                  ) : null}
                </div>

                {isTeacher ? (
                  <div className="pbc-content-card__summary" aria-label={t("pcQuickSummary")}>
                    <span className="pbc-content-card__metric">
                      <span className="pbc-content-card__metric-icon" aria-hidden>
                        <PbcIcon name="management" size={14} />
                      </span>
                      <span className="pbc-content-card__metric-value">{studentCount}</span>
                      <span className="pbc-content-card__metric-label">{t("pcTabStudents")}</span>
                    </span>
                    <span className="pbc-content-card__metric">
                      <span className="pbc-content-card__metric-icon" aria-hidden>
                        <PbcIcon name="assignment" size={14} />
                      </span>
                      <span className="pbc-content-card__metric-value">{activityCount}</span>
                      <span className="pbc-content-card__metric-label">{t("pcActivities")}</span>
                    </span>
                    <span className="pbc-content-card__metric">
                      <span className="pbc-content-card__metric-icon" aria-hidden>
                        <PbcIcon name="toGrade" size={14} />
                      </span>
                      <span className="pbc-content-card__metric-value">{pendingGradeCount}</span>
                      <span className="pbc-content-card__metric-label">{t("pcFilterToGrade")}</span>
                    </span>
                  </div>
                ) : showStudentActivity ? (
                  <div className="pbc-content-card__summary">
                    <span className="pbc-content-card__metric">
                      <span className="pbc-content-card__metric-icon" aria-hidden>
                        <PbcIcon name="assignment" size={14} />
                      </span>
                      <span className="pbc-content-card__metric-value">{activityCount}</span>
                      <span className="pbc-content-card__metric-label">{t("pcActivities")}</span>
                    </span>
                  </div>
                ) : null}

                {isTeacher && studentCount === 0 ? (
                  <p className="pbc-content-card__usage">
                    <span aria-hidden>
                      <PbcIcon name="attention" size={16} />
                    </span>{" "}
                    {t("pcCourseNoStudentsYet")}
                  </p>
                ) : null}

                {hasClassroom ? (
                  <span className="pbc-course-card__classroom">
                    <span aria-hidden>
                      <PbcIcon name="connected" size={12} />
                    </span>
                    {t("pcClassroomLinked")}
                  </span>
                ) : null}
              </div>
              <div className="pbc-content-card__actions-row pbc-content-card__direct-actions">
                {readOnly ? (
                  <button type="button" className="pbc-btn pbc-btn--ghost pbc-btn--sm" onClick={() => onPreviewCourse?.(c)}>
                    {t("pcOpenCourse")}
                    <span aria-hidden><PbcIcon name="next" size={14} /></span>
                  </button>
                ) : (
                  <Link to={`/dashboard/classes/${c.course_id}`} className="pbc-content-card__link">
                    {t("pcOpenCourse")}
                    <span aria-hidden><PbcIcon name="next" size={14} /></span>
                  </Link>
                )}
              </div>
            </article>
          );
        }

        return (
          <Link
            key={c.course_id}
            to={`/dashboard/classes/${c.course_id}`}
            className="pbc-course-card"
          >
            <div className="pbc-course-card__body">
              <div className="pbc-course-card__top">
                <div className="pbc-course-card__lead">
                  <span
                    className={`pbc-course-card__icon pbc-course-card__icon--${iconTone}`}
                    aria-hidden
                  >
                    <IconCourseCompact />
                  </span>
                  <div className="pbc-course-card__identity">
                    <p className="pbc-course-card__title">{c.course_title}</p>
                    <p className="pbc-course-card__meta">{orgLabel}</p>
                  </div>
                </div>
                {rb ? (
                  <span className={`pbc-badge pbc-badge--${rb.variant} pbc-course-card__role`}>
                    {rb.label}
                  </span>
                ) : null}
              </div>

              {isTeacher ? (
                <div className="pbc-course-card__metrics" aria-label={t("pcQuickSummary")}>
                  <span className="pbc-course-card__metric">
                    <span className="pbc-course-card__metric-icon" aria-hidden>
                      <PbcIcon name="management" size={14} />
                    </span>
                    <span className="pbc-course-card__metric-value">{studentCount}</span>
                    <span className="pbc-course-card__metric-label">{t("pcTabStudents")}</span>
                  </span>
                  <span className="pbc-course-card__metric">
                    <span className="pbc-course-card__metric-icon" aria-hidden>
                      <PbcIcon name="assignment" size={14} />
                    </span>
                    <span className="pbc-course-card__metric-value">{activityCount}</span>
                    <span className="pbc-course-card__metric-label">{t("pcActivities")}</span>
                  </span>
                  <span className="pbc-course-card__metric">
                    <span className="pbc-course-card__metric-icon" aria-hidden>
                      <PbcIcon name="toGrade" size={14} />
                    </span>
                    <span className="pbc-course-card__metric-value">{pendingGradeCount}</span>
                    <span className="pbc-course-card__metric-label">{t("pcFilterToGrade")}</span>
                  </span>
                </div>
              ) : showStudentActivity ? (
                <div className="pbc-course-card__metrics">
                  <span className="pbc-course-card__metric">
                    <span className="pbc-course-card__metric-icon" aria-hidden>
                      <PbcIcon name="assignment" size={14} />
                    </span>
                    <span className="pbc-course-card__metric-value">{activityCount}</span>
                    <span className="pbc-course-card__metric-label">{t("pcActivities")}</span>
                  </span>
                </div>
              ) : null}

              {isTeacher && studentCount === 0 ? (
                <p className="pbc-course-card__hint">
                  <span className="pbc-course-card__hint-icon" aria-hidden>
                    <PbcIcon name="attention" size={16} />
                  </span>
                  {t("pcCourseNoStudentsYet")}
                </p>
              ) : null}

              {hasClassroom ? (
                <span className="pbc-course-card__classroom">
                  <span aria-hidden>
                    <PbcIcon name="connected" size={12} />
                  </span>
                  {t("pcClassroomLinked")}
                </span>
              ) : null}
            </div>
            <span className="pbc-course-card__cta">
              {t("pcOpenCourse")}
              <span aria-hidden>
                <PbcIcon name="next" size={14} />
              </span>
            </span>
          </Link>
        );
      })}
    </div>
  );
}

function attentionLabel(item) {
  if (item.kind === "pending_grades") {
    return t("pcAttentionPendingGrades")
      .replace("{n}", String(item.count))
      .replace("{course}", item.title);
  }
  if (item.kind === "no_students") {
    return t("pcAttentionNoStudents").replace("{course}", item.title);
  }
  if (item.kind === "no_activities") {
    return t("pcAttentionNoActivities").replace("{course}", item.title);
  }
  return item.title;
}

function attentionCta(kind) {
  if (kind === "no_students") return t("pcAddStudents");
  if (kind === "no_activities") return t("pcCreateActivity");
  if (kind === "pending_grades") return t("pcGrade");
  return null;
}

function AttentionIcon({ kind }) {
  if (kind === "no_students") return <IconPeople />;
  if (kind === "no_activities") return <IconClipboard />;
  if (kind === "pending_grades") return <IconGrade />;
  return <IconCourseCompact />;
}

function MetricIcon({ id }) {
  if (id === "students" || id === "student") return <PbcIcon name="management" size={18} />;
  if (id === "activities") return <PbcIcon name="assignment" size={18} />;
  if (id === "pending") return <PbcIcon name="toGrade" size={18} />;
  return <PbcIcon name="courses" size={18} />;
}

function MetricsRow({ summary }) {
  if (!summary.length) return null;
  return (
    <section className="pbc-metrics" aria-label={t("pcQuickSummary")}>
      {summary.map((s) => (
        <div
          key={s.id}
          className={`pbc-metric-card${s.highlight ? " pbc-metric-card--highlight" : ""}`}
        >
          <span className="pbc-metric-card__icon" aria-hidden>
            <MetricIcon id={s.id} />
          </span>
          <span className="pbc-metric-card__body">
            <span className="pbc-metric-card__value">{s.value}</span>
            <span className="pbc-metric-card__label">{s.label}</span>
          </span>
        </div>
      ))}
    </section>
  );
}

export default function PyBotClassHome({
  user,
  orgs = [],
  courses = [],
  isSuperAdmin = false,
  hasStaffAccess = false,
  preferredRole = null,
  onCreateCourse,
  onJoinCourse,
  classesView = "home",
  catalog = "mine",
  onSelectCatalog,
}) {
  const [roleFilter, setRoleFilter] = useState("all");
  const [academicMode, setAcademicMode] = useState("student");
  const [orgFilter, setOrgFilter] = useState("");
  const [classroomLinked, setClassroomLinked] = useState(null);
  const location = useLocation();

  // Presentation vs authorization — never merge these concepts.
  const wantsTeacher = wantsTeacherExperience(preferredRole);
  // Create course is available to every authenticated person (personal course path).
  const canCreateCourse = true;
  // Factual org-staff capabilities (Classroom import, etc.) — never preferred_role.
  const canTeach = canUseTeacherCapabilities(hasStaffAccess);
  const teachesAnyCourse = useMemo(
    () => courses.some((c) => normalizeCourseRole(c.my_course_role) === "teacher"),
    [courses],
  );
  // Attention / teaching affordances follow factual course teacher roles OR org staff.
  const hasTeachingContext = canTeach || teachesAnyCourse;

  const view = classesView || resolveClassesView({
    view: new URLSearchParams(location.search).get("view"),
    hash: location.hash,
  });
  const isCoursesView = view === "courses";

  useEffect(() => {
    let cancelled = false;
    // Authorization: Classroom teacher link only when hasStaffAccess (org staff)
    if (!user?.id || !hasStaffAccess) {
      setClassroomLinked(false);
      return undefined;
    }
    void getStoredGoogleRefreshToken(user.id).then((stored) => {
      if (cancelled) return;
      setClassroomLinked(
        !!(stored?.classroom_linked_at || stored?.google_refresh_token || stored?.google_token_expires_at),
      );
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id, hasStaffAccess]);

  useEffect(() => {
    const content = document.querySelector(".pbc-dashboard__content");
    if (location.pathname !== "/dashboard/classes") return;
    content?.scrollTo({ top: 0, behavior: "smooth" });
    window.scrollTo(0, 0);
  }, [location.pathname, location.search, isCoursesView]);

  const meta = user?.user_metadata || {};
  const firstName =
    (meta.full_name || meta.name || user?.email?.split("@")[0] || t("pcUser")).split(" ")[0];

  const orgMemberships = useMemo(
    () =>
      orgs.map((o) => ({
        id: o.org_id || o.id,
        name: o.org_name || o.name,
        role: o.role,
        country_code: o.country_code,
      })),
    [orgs],
  );

  const orgById = useMemo(
    () => new Map(orgMemberships.map((org) => [org.id, org])),
    [orgMemberships],
  );

  const badges = useMemo(
    () =>
      computeAccountRoleBadges({
        orgs: orgMemberships,
        courses,
        isSuperAdmin,
      }).map((b) => ({
        ...b,
        label:
          b.id === "gestion"
            ? t("pcManagement")
            : b.id === "docente"
              ? t("pcTeacher")
              : b.id === "alumno"
                ? t("pcStudent")
                : b.label,
      })),
    [orgMemberships, courses, isSuperAdmin],
  );

  const summary = useMemo(
    () =>
      computeQuickSummary({ courses, isSuperAdmin }).map((s) => ({
        ...s,
        label:
          s.id === "courses"
            ? t("pcCourses")
            : s.id === "teacher"
              ? t("pcAsTeacher")
              : s.id === "student"
                ? t("pcAsStudent")
                : s.id === "pending"
                  ? t("pcFilterToGrade")
                  : s.id === "students"
                    ? t("pcStudentsYourCourses")
                    : s.id === "activities"
                      ? t("pcActivities")
                      : s.label,
      })),
    [courses, isSuperAdmin],
  );

  const filtered = useMemo(() => {
    let rows = courses;
    if (roleFilter === "teacher") {
      rows = rows.filter((c) => normalizeCourseRole(c.my_course_role) === "teacher");
    }
    if (roleFilter === "student") {
      rows = rows.filter((c) => normalizeCourseRole(c.my_course_role) === "student");
    }
    if (orgFilter) rows = rows.filter((c) => c.org_id === orgFilter);
    return rows;
  }, [courses, roleFilter, orgFilter]);

  const attentionItems = useMemo(
    () => (hasTeachingContext ? buildTeacherAttentionItems(courses) : []),
    [courses, hasTeachingContext],
  );

  const recentCourses = useMemo(() => {
    const teaching = courses.filter((c) => normalizeCourseRole(c.my_course_role) === "teacher");
    const studying = courses.filter((c) => normalizeCourseRole(c.my_course_role) === "student");
    const pool = hasTeachingContext
      ? teaching.length
        ? teaching
        : courses
      : studying.length
        ? studying
        : courses;
    return pool.slice(0, 6);
  }, [courses, hasTeachingContext]);

  const studentCourses = useMemo(
    () => courses.filter((c) => normalizeCourseRole(c.my_course_role) === "student"),
    [courses],
  );

  // Student Home primary CTA: best real destination already in Home data (no extra fetch).
  const continueCourse = recentCourses[0] || null;

  const primaryCountry = orgMemberships.find((o) => o.country_code)?.country_code;
  const onClassroomConnect = () => {
    void connectGoogleClassroom("/dashboard/classes", { mode: "teacher" });
  };

  const classroomStatusLabel =
    classroomLinked == null ? "…" : classroomLinked ? t("pcLinked") : t("pcNotLinked");

  const homeLead = t("pcHomeLead");
  // Authoritative student vs teacher Home: factual teaching context, not preferred_role.
  const isStudentHome = !hasTeachingContext;

  if (isCoursesView) {
    return (
      <div className="pbc-home pbc-home--courses-view">
        <div className="pbc-home__main pbc-home__main--courses">
          <header className="pbc-hero-block pbc-courses-header">
            <div className="pbc-hero-block__identity">
              <span aria-hidden>
                <UxIcon name="courses" size={48} />
              </span>
              <div className="pbc-hero-block__text">
                <h1 className="pbc-hero-block__title">{t("pcCourses")}</h1>
                <p className="pbc-hero-block__subtitle">{t("pcCoursesViewLead")}</p>
              </div>
            </div>
            <div className="pbc-hero-block__actions">
              <button type="button" className="pbc-btn pbc-btn--primary" onClick={onCreateCourse}>
                <span aria-hidden>
                  <CompactCreateIcon />
                </span>
                {t("pcCreateCourse")}
              </button>
              <button type="button" className="pbc-btn pbc-btn--ghost" onClick={onJoinCourse}>
                <span aria-hidden>
                  <CompactJoinIcon />
                </span>
                {t("pcJoinCourse")}
              </button>
              <Link to={INSTITUTIONS_HREF} className="pbc-btn pbc-btn--ghost">
                <span aria-hidden>
                  <PbcIcon name="institution" size={18} />
                </span>
                {t("pcInstitutions")}
              </Link>
            </div>
          </header>

          {isSuperAdmin ? (
            <div className="pbc-courses-toolbar">
              <div className="pbc-filter-tabs" role="group" aria-label={t("pcCourseCatalogView")}>
                {[
                  ["all", t("pcAllCoursesCatalog")],
                  ["mine", t("pcMyCourses")],
                  ["people", t("pcCoursesByAccount")],
                ].map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={catalog === id}
                    className={`pbc-filter-tab${catalog === id ? " pbc-filter-tab--active" : ""}`}
                    onClick={() => onSelectCatalog(id)}
                  >{label}</button>
                ))}
              </div>
            </div>
          ) : null}
          {isSuperAdmin && catalog === "all" ? (
            <Suspense fallback={<p role="status">{t("pcLoading")}</p>}>
              <SuperAdminCourseCatalog
                section="courses"
                orgById={orgById}
                mode={academicMode}
                onMode={setAcademicMode}
                courseCatalog
              />
            </Suspense>
          ) : isSuperAdmin && catalog === "people" ? (
            <Suspense fallback={<p role="status">{t("pcLoading")}</p>}>
              <AdminUserCourses />
            </Suspense>
          ) : (
            <section id="mis-cursos" className="pbc-courses-section" aria-labelledby="courses-heading">
              <div className="pbc-courses-toolbar">
                <h2 id="courses-heading" className="pbc-section-head__title">
                  {t("pcMyCourses")}
                </h2>
                <div className="pbc-courses-toolbar__controls">
                  <div className="pbc-filter-tabs" role="tablist" aria-label={t("pcFilterByRole")}>
                    {[
                      { id: "all", label: t("pcAll") },
                      { id: "teacher", label: t("pcTeacher") },
                      { id: "student", label: t("pcStudent") },
                    ].map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={roleFilter === tab.id}
                        className={`pbc-filter-tab${roleFilter === tab.id ? " pbc-filter-tab--active" : ""}`}
                        onClick={() => setRoleFilter(tab.id)}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  {orgMemberships.length > 1 ? (
                    <select
                      className="pbc-select pbc-courses-toolbar__org"
                      value={orgFilter}
                      onChange={(e) => setOrgFilter(e.target.value)}
                      aria-label={t("pcFilterInstitution")}
                    >
                      <option value="">{t("pcAllInstitutions")}</option>
                      {orgMemberships.map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.name}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </div>
              </div>

              <CourseCards
                filtered={filtered}
                canTeach={canCreateCourse}
                wantsTeacher={wantsTeacher}
                onCreateCourse={onCreateCourse}
                onJoinCourse={onJoinCourse}
                variant="courses"
              />
            </section>
          )}
        </div>
      </div>
    );
  }

  // ── HOME student (learning-first; gated by !hasTeachingContext) ──────────
  if (isStudentHome) {
    return (
      <div className="pbc-home pbc-home--student">
        <div className="pbc-home__main">
          {isSuperAdmin ? <AdminMenuShortcuts /> : null}
          <StudentHomeOverview
            firstName={firstName}
            studentCourseCount={studentCourses.length}
            continueCourse={continueCourse}
            secondaryAction={<AiDraftsHomeLink />}
            onCreateCourse={onCreateCourse}
            onJoinCourse={onJoinCourse}
          />

          <section className="pbc-recent-courses" aria-labelledby="recent-courses-heading">
            <div className="pbc-section-head">
              <h2 id="recent-courses-heading" className="pbc-section-head__title">
                {t("pcRecentCourses")}
              </h2>
              <Link to="/dashboard/classes?view=courses" className="pbc-btn pbc-btn--ghost pbc-btn--sm">
                {t("pcViewAllCourses")}
              </Link>
            </div>
            <CourseCards
              filtered={recentCourses}
              canTeach={canCreateCourse}
              wantsTeacher={wantsTeacher}
              onCreateCourse={onCreateCourse}
              onJoinCourse={onJoinCourse}
              variant="courses"
            />
          </section>
        </div>

        <aside className="pbc-home__aside">
          <div className="pbc-panel-card">
            <h3 className="pbc-panel-card__title">{t("pcMyAccount")}</h3>
            {primaryCountry ? (
              <p className="pbc-account-card__email" style={{ marginTop: 0 }}>
                {countryNameByCode(primaryCountry)}
              </p>
            ) : null}
            <RoleBadges badges={badges} />
            <Link
              to="/dashboard/classes?panel=account"
              className="pbc-btn pbc-btn--ghost pbc-btn--sm pbc-panel-card__action"
            >
              {t("pcAccount")}
            </Link>
          </div>
        </aside>
      </div>
    );
  }

  // ── HOME teacher (situation center; preserved) ───────────────────────────
  return (
    <div className="pbc-home">
      <div className="pbc-home__main">
        {isSuperAdmin ? <AdminMenuShortcuts /> : null}
        <header className="pbc-hero-block">
          <div className="pbc-hero-block__identity">
            <span aria-hidden>
              <UxIcon name="home" size={48} />
            </span>
            <div className="pbc-hero-block__text">
              <h1 className="pbc-hero-block__title">
                {t("pcHello")}, {firstName}
              </h1>
              <p className="pbc-hero-block__subtitle">{homeLead}</p>
            </div>
          </div>
          <div className="pbc-hero-block__actions">
            <button type="button" className="pbc-btn pbc-btn--primary" onClick={onCreateCourse}>
              <span aria-hidden>
                <CompactCreateIcon />
              </span>
              {t("pcCreateCourse")}
            </button>
            <a href="/" className="pbc-btn pbc-btn--ghost">
              <span aria-hidden>
                <CompactIdeIcon />
              </span>
              {t("pcOpenIde")}
            </a>
            <AiDraftsHomeLink />
            {hasStaffAccess ? (
              <button
                type="button"
                className={`pbc-classroom-status${
                  classroomLinked ? " pbc-classroom-status--on" : " pbc-classroom-status--off"
                }`}
                onClick={onClassroomConnect}
                title={
                  classroomLinked
                    ? t("pcClassroomLinkedReauth")
                    : t("pcClassroomNotLinkedClick")
                }
                aria-label={
                  classroomLinked
                    ? t("pcClassroomLinkedReauthLabel")
                    : t("pcLinkClassroom")
                }
              >
                <span className="pbc-classroom-status__icon" aria-hidden>
                  <GoogleClassroomIcon />
                </span>
                <span className="pbc-classroom-status__meta">
                  <span className="pbc-classroom-status__name">{t("pcIntegrationOptional")}</span>
                  <span className="pbc-classroom-status__state">
                    <span className="pbc-classroom-status__dot" aria-hidden />
                    {classroomStatusLabel}
                  </span>
                </span>
              </button>
            ) : null}
          </div>
        </header>

        <MetricsRow summary={summary} />

        <div className="pbc-action-grid">
          <button type="button" className="pbc-action-card pbc-action-card--create" onClick={onCreateCourse}>
            <span className="pbc-action-card__icon pbc-action-card__icon--blue" aria-hidden>
              <CompactCreateIcon />
            </span>
            <span className="pbc-action-card__body">
              <span className="pbc-action-card__title">{t("pcCreateCourse")}</span>
              <span className="pbc-action-card__desc">{t("pcActionCreateCourseHint")}</span>
            </span>
          </button>

          <Link to="/dashboard/content" className="pbc-action-card pbc-action-card--content">
            <span className="pbc-action-card__icon" aria-hidden>
              <CompactContentIcon />
            </span>
            <span className="pbc-action-card__body">
              <span className="pbc-action-card__title">{t("pcCreateContent")}</span>
              <span className="pbc-action-card__desc">{t("pcActionCreateContentHint")}</span>
            </span>
          </Link>

          <button type="button" className="pbc-action-card pbc-action-card--join" onClick={onJoinCourse}>
            <span className="pbc-action-card__icon pbc-action-card__icon--violet" aria-hidden>
              <CompactJoinIcon />
            </span>
            <span className="pbc-action-card__body">
              <span className="pbc-action-card__title">{t("pcJoinCourse")}</span>
              <span className="pbc-action-card__desc">{t("pcActionJoinCourseHint")}</span>
            </span>
          </button>

          <a href="/" className="pbc-action-card pbc-action-card--ide">
            <span className="pbc-action-card__icon pbc-action-card__icon--indigo" aria-hidden>
              <CompactIdeIcon />
            </span>
            <span className="pbc-action-card__body">
              <span className="pbc-action-card__title">{t("pcOpenIde")}</span>
              <span className="pbc-action-card__desc">{t("pcActionOpenIdeHint")}</span>
            </span>
          </a>
        </div>

        {hasTeachingContext && attentionItems.length > 0 ? (
          <section className="pbc-attention" aria-labelledby="attention-heading">
            <h2 id="attention-heading" className="pbc-section-head__title">
              {t("pcNeedsAttention")}
            </h2>
            <ul className="pbc-attention__list">
              {attentionItems.slice(0, 8).map((item) => {
                const cta = attentionCta(item.kind);
                return (
                  <li key={item.id}>
                    <Link to={item.href} className="pbc-attention__item">
                      <span className={`pbc-attention__icon pbc-attention__icon--${item.kind}`} aria-hidden>
                        <AttentionIcon kind={item.kind} />
                      </span>
                      <span className="pbc-attention__body">
                        <span className="pbc-attention__label">{attentionLabel(item)}</span>
                        {cta ? <span className="pbc-attention__cta">{cta}</span> : null}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        <section className="pbc-recent-courses" aria-labelledby="recent-courses-heading">
          <div className="pbc-section-head">
            <h2 id="recent-courses-heading" className="pbc-section-head__title">
              {t("pcRecentCourses")}
            </h2>
            <Link to="/dashboard/classes?view=courses" className="pbc-btn pbc-btn--ghost pbc-btn--sm">
              {t("pcViewAllCourses")}
            </Link>
          </div>
          <CourseCards
            filtered={recentCourses}
            canTeach={canCreateCourse}
            wantsTeacher={wantsTeacher}
            onCreateCourse={onCreateCourse}
            onJoinCourse={onJoinCourse}
            variant="courses"
          />
        </section>
      </div>

      <aside className="pbc-home__aside">
        <div className="pbc-panel-card">
          <h3 className="pbc-panel-card__title">{t("pcMyAccount")}</h3>
          {primaryCountry ? (
            <p className="pbc-account-card__email" style={{ marginTop: 0 }}>
              {countryNameByCode(primaryCountry)}
            </p>
          ) : null}
          <RoleBadges badges={badges} />
          <Link
            to="/dashboard/classes?panel=account"
            className="pbc-btn pbc-btn--ghost pbc-btn--sm pbc-panel-card__action"
          >
            {t("pcAccount")}
          </Link>
        </div>
        <div className="pbc-panel-card" aria-label="Tutor IA">
          <div className="pbc-panel-card__ux">
            <span aria-hidden>
              <UxIcon name="aiChat" size={56} />
            </span>
            <h3 className="pbc-panel-card__title">Tutor IA</h3>
          </div>
        </div>
      </aside>
    </div>
  );
}
