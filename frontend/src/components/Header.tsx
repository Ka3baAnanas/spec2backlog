import { motion, useReducedMotion } from "framer-motion";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import type { UserRole } from "../api/client";
import { ChevronDown } from "./Icons";
import { useRunStreamContext } from "../hooks/useRunStream";
import { selectGenerationStats } from "../lib/runState";
import { errorMessage } from "../lib/errors";
import { useToast } from "./Toast";

export function Header() {
  const location = useLocation();
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const auth = useAuth();
  const toast = useToast();
  const [menuOpen, setMenuOpen] = useState(false);
  const segments = location.pathname.split("/").filter(Boolean);
  const projectId = segments[0] === "p" ? segments[1] : undefined;
  const isAdmin = auth.user?.role === "admin";
  const stream = useRunStreamContext();
  const stats = selectGenerationStats(stream.state, 0);
  const generating =
    stream.state.stages.generation.status === "active" && Boolean(stream.projectId);

  const signOut = async () => {
    try {
      await auth.logout();
      navigate("/login", { replace: true });
    } catch (error) {
      toast({ tone: "error", title: "Could not sign out", message: errorMessage(error) });
    }
  };

  return (
    <header className="site-header">
      <div className="container header-inner">
        <Link to="/" className="brand" aria-label="Spec2Backlog home">
          <img className="brand__logo" src="/ey-logo-dark.svg" alt="EY" />
          <span className="brand__name hero__eyebrow">
            <span aria-hidden="true" />
            CORTEX AI
          </span>
        </Link>

        <nav className="main-nav" aria-label="Primary">
          {isAdmin ? (
            <Link to="/" className="nav-link is-active" aria-current="page">
              Account management
              <motion.span
                layoutId="nav-underline"
                className="nav-link__underline"
                transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 36 }}
              />
            </Link>
          ) : (
            <>
              <Link
                to="/"
                className={`nav-link ${!projectId ? "is-active" : ""}`.trim()}
                aria-current={!projectId ? "page" : undefined}
              >
                Projects
                {!projectId && (
                  <motion.span
                    layoutId="nav-underline"
                    className="nav-link__underline"
                    transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 36 }}
                  />
                )}
              </Link>
              {projectId && (
                <Link
                  to={`/p/${projectId}`}
                  className="nav-link is-active"
                  aria-current="page"
                >
                  Project
                  <motion.span
                    layoutId="nav-underline"
                    className="nav-link__underline"
                    transition={
                      reduced ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 36 }
                    }
                  />
                </Link>
              )}
            </>
          )}
        </nav>

        <div className="header-right">
          {generating && (
            <Link
              to={`/p/${stream.projectId}`}
              className="header-run-badge"
              aria-label="Open live generation progress"
            >
              <span className="header-run-badge__dot" aria-hidden="true" />
              Generating {stats.completed}/{stats.total || "…"}
            </Link>
          )}
          <div className="account-menu">
            <button
              type="button"
              className="account-menu__trigger"
              aria-expanded={menuOpen}
              aria-controls="account-menu-panel"
              onClick={() => setMenuOpen((open) => !open)}
            >
              <span className="account-menu__avatar" aria-hidden="true">
                {auth.user?.email?.[0]?.toUpperCase() ?? "A"}
              </span>
              <span className="account-menu__label">Account</span>
              <ChevronDown
                className={`account-menu__chevron ${menuOpen ? "is-open" : ""}`}
                size={14}
              />
            </button>
            {menuOpen && (
              <div className="account-menu__panel" id="account-menu-panel">
                <div className="account-menu__identity">
                  <strong>{auth.user?.email}</strong>
                  <span>
                    {auth.user?.role === "product_owner"
                      ? "Product Owner account"
                      : auth.user?.role === "admin"
                        ? "Administrator account"
                        : "Developer account"}
                  </span>
                </div>
                {auth.user?.role === "product_owner" && (
                  <label className="account-menu__preview">
                    <span>Preview interface as</span>
                    <select
                      className="input"
                      value={auth.previewRole}
                      onChange={(event) =>
                        auth.setPreviewRole(event.target.value as UserRole)
                      }
                    >
                      <option value="product_owner">Product Owner</option>
                      <option value="developer">Developer (view only)</option>
                    </select>
                  </label>
                )}
                {auth.user?.role === "developer" && (
                  <p className="account-menu__read-only">Developer access · view assigned projects only</p>
                )}
                {auth.canManage && (
                  <Link
                    className="account-menu__link"
                    to="/users"
                    onClick={() => setMenuOpen(false)}
                  >
                    Manage developers and access
                  </Link>
                )}
                <button type="button" className="account-menu__signout" onClick={() => void signOut()}>
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
