import { AnimatePresence, MotionConfig } from "framer-motion";
import { useEffect, useState } from "react";
import { Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth/AuthContext";
import { Header } from "./components/Header";
import { PageTransition } from "./components/PageTransition";
import { RunStreamProvider } from "./hooks/useRunStream";
import { ToastProvider } from "./components/Toast";
import Login from "./pages/Login";
import Project from "./pages/Project";
import Projects from "./pages/Projects";
import Users from "./pages/Users";
import "./styles-auth.css";

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [pathname]);
  return null;
}

function NotFound() {
  const { pathname } = useLocation();
  const { user } = useAuth();
  const homeLabel = user?.role === "admin" ? "Retour aux comptes" : "Retour aux projets";
  return (
    <div className="container" style={{ padding: "64px 0", textAlign: "center" }}>
      <h1>Page introuvable</h1>
      <p>
        Aucune page ne correspond à <code>{pathname}</code>.
      </p>
      <Link to="/">{homeLabel}</Link>
    </div>
  );
}

function useTrackedProjectId(isAdmin: boolean) {
  const { pathname } = useLocation();
  const match = pathname.match(/^\/p\/([^/]+)/);
  const routeId = match ? decodeURIComponent(match[1]) : undefined;
  const [tracked, setTracked] = useState<string | undefined>(routeId);

  useEffect(() => {
    if (routeId) setTracked(routeId);
  }, [routeId]);

  return isAdmin ? undefined : tracked;
}

function AnimatedRoutes() {
  const location = useLocation();
  const { user } = useAuth();
  return (
    <AnimatePresence mode="wait" initial={false}>
      <PageTransition key={location.pathname}>
        <Routes location={location}>
          <Route path="/" element={user?.role === "admin" ? <Users /> : <Projects />} />
          <Route
            path="/p/:id"
            element={user?.role === "admin" ? <Navigate to="/" replace /> : <Project />}
          />
          <Route
            path="/users"
            element={user?.role === "admin" ? <Navigate to="/" replace /> : <Users />}
          />
          <Route path="/login" element={<Navigate to="/" replace />} />
          <Route path="/admin/*" element={<Navigate to="/" replace />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </PageTransition>
    </AnimatePresence>
  );
}

function AppContent() {
  const { user, isLoading } = useAuth();
  const projectId = useTrackedProjectId(user?.role === "admin");

  if (isLoading) {
    return <main className="auth-page"><p className="muted-small">Checking your session…</p></main>;
  }

  if (!user) return <Login />;

  return (
    <RunStreamProvider projectId={projectId}>
      <ToastProvider>
        <ScrollToTop />
        <Header />
        <main className="app-main">
          <AnimatedRoutes />
        </main>
        <footer className="site-footer">
          <div className="container site-footer__inner">
            <div className="site-footer__left">
              <span className="site-footer__beam" aria-hidden="true" />
              <span>Spec2Backlog</span>
            </div>
            <span>Prototype · Human-in-the-loop business analysis · Data stays in your environment</span>
          </div>
        </footer>
      </ToastProvider>
    </RunStreamProvider>
  );
}

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </MotionConfig>
  );
}
