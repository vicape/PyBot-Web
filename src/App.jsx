import { BrowserRouter, Routes, Route } from "react-router-dom";
import { GoogleOAuthProvider } from "@react-oauth/google";
import PyBotIDE from "./PyBotIDE.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import EmailAuthPage, { EmailAuthLinkPage } from "./pages/EmailAuthPage.jsx";
import DashboardPage from "./pages/DashboardPage.jsx";
import AuthCallbackPage from "./pages/AuthCallbackPage.jsx";
import ClassroomAuthCallbackPage from "./pages/ClassroomAuthCallbackPage.jsx";
import OrgCoursesPage from "./pages/OrgCoursesPage.jsx";
import ClassicCourseRedirect from "./pages/ClassicCourseRedirect.jsx";
import JoinOrgPage from "./pages/JoinOrgPage.jsx";
import ActivityPage from "./pages/ActivityPage.jsx";
import AdminPage from "./pages/AdminPage.jsx";
import PyBotClassPage from "./pages/PyBotClassPage.jsx";
import PyBotClassCoursePage from "./pages/PyBotClassCoursePage.jsx";
import MyContentPage from "./pages/MyContentPage.jsx";
import ContentEditorPage from "./pages/ContentEditorPage.jsx";
import ContentPreviewPage from "./pages/ContentPreviewPage.jsx";
import LessonEditorPage from "./pages/LessonEditorPage.jsx";
import CommunityPage from "./pages/CommunityPage.jsx";
import SharedContentPage from "./pages/SharedContentPage.jsx";
import MyRubricsPage from "./pages/MyRubricsPage.jsx";
import AiDraftsPage, { aiDraftsEnabled } from "./pages/AiDraftsPage.jsx";
import TelemetryBootstrap from "./components/TelemetryBootstrap.jsx";
import { isSupabaseConfigured } from "./supabaseClient.js";

function AppRoutes() {
  return (
    <BrowserRouter>
      <TelemetryBootstrap />
      <Routes>
        <Route path="/" element={<PyBotIDE />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/login/email" element={<EmailAuthPage />} />
        <Route path="/auth/email-confirm" element={<EmailAuthLinkPage key="signup" intent="signup" />} />
        <Route path="/auth/password-reset" element={<EmailAuthLinkPage key="recovery" intent="recovery" />} />
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route path="/auth/classroom/callback" element={<ClassroomAuthCallbackPage />} />
        <Route path="/join" element={<JoinOrgPage />} />
        <Route path="/actividad/:activityId" element={<ActivityPage />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/dashboard/admin" element={<AdminPage />} />
        <Route path="/dashboard/classes" element={<PyBotClassPage />} />
        <Route path="/dashboard/classes/:courseId" element={<PyBotClassCoursePage />} />
        <Route path="/dashboard/content" element={<MyContentPage />} />
        <Route path="/dashboard/content/:contentId" element={<ContentEditorPage />} />
        <Route path="/dashboard/content/:contentId/preview" element={<ContentPreviewPage />} />
        <Route path="/dashboard/content/:contentId/lessons/:lessonId" element={<LessonEditorPage />} />
        {aiDraftsEnabled && <Route path="/dashboard/ai-drafts" element={<AiDraftsPage />} />}
        <Route path="/dashboard/rubrics" element={<MyRubricsPage />} />
        <Route path="/dashboard/community" element={<CommunityPage />} />
        <Route path="/dashboard/community/:contentId" element={<SharedContentPage />} />
        <Route path="/dashboard/org/:orgId" element={<OrgCoursesPage />} />
        <Route
          path="/dashboard/org/:orgId/course/:courseId"
          element={<ClassicCourseRedirect />}
        />
      </Routes>
    </BrowserRouter>
  );
}

export default function App() {
  const supabaseReady = isSupabaseConfigured();
  const rawClient =
    typeof import.meta.env.VITE_GOOGLE_CLIENT_ID === "string"
      ? import.meta.env.VITE_GOOGLE_CLIENT_ID.trim()
      : "";
  const googleClientReady = rawClient.length > 0;

  if (!supabaseReady && googleClientReady) {
    return (
      <GoogleOAuthProvider clientId={rawClient}>
        <AppRoutes />
      </GoogleOAuthProvider>
    );
  }

  return <AppRoutes />;
}
