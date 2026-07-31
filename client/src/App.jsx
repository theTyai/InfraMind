import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router-dom";
import { PublicLayout, AppLayout, RequireAuth } from "./layouts/Layouts";
import { SignIn, SignUp, ForgotPassword, ResetPassword } from "./pages/AuthPages";
import { Dashboard, ProjectsPage, TemplatesPage, ActivityPage, SettingsPage } from "./pages/AppPages";
import { Spinner } from "./components/ui";

const Landing = lazy(() => import("./pages/Landing"));
const Docs = lazy(() => import("./pages/Docs"));
const NewBlueprint = lazy(() => import("./pages/NewBlueprint"));
const Generation = lazy(() => import("./pages/Generation"));
const NotFound = lazy(() => import("./pages/NotFound"));
const DemoWorkspacePage = lazy(() => import("./workspace/WorkspacePages").then(m => ({ default: m.DemoWorkspacePage })));
const ProjectWorkspacePage = lazy(() => import("./workspace/WorkspacePages").then(m => ({ default: m.ProjectWorkspacePage })));

const Fallback = () => (
  <div style={{ height: "100vh", display: "grid", placeItems: "center" }}>
    <Spinner />
  </div>
);

export default function App() {
  return (
    <Suspense fallback={<Fallback />}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path="/" element={<Landing />} />
          <Route path="/docs" element={<Docs />} />
        </Route>
        <Route path="/signin" element={<SignIn />} />
        <Route path="/signup" element={<SignUp />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/demo/:slug/:ws?/:sub?" element={<DemoWorkspacePage />} />
        <Route
          path="/app"
          element={
            <RequireAuth>
              <AppLayout />
            </RequireAuth>
          }
        >
          <Route index element={<Dashboard />} />
          <Route path="projects" element={<ProjectsPage />} />
          <Route path="templates" element={<TemplatesPage />} />
          <Route path="activity" element={<ActivityPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="new" element={<NewBlueprint />} />
        </Route>
        <Route
          path="/app/p/:projectId/generate"
          element={
            <RequireAuth>
              <Generation />
            </RequireAuth>
          }
        />
        <Route
          path="/app/p/:projectId/:ws?/:sub?"
          element={
            <RequireAuth>
              <ProjectWorkspacePage />
            </RequireAuth>
          }
        />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
