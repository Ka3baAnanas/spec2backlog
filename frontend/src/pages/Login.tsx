import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { Button } from "../components/Button";
import { ShieldCheck } from "../components/Icons";
import { errorMessage } from "../lib/errors";
import type { UserRole } from "../api/client";

export default function Login() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<UserRole>("product_owner");
  const [mode, setMode] = useState<"login" | "register">("login");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      if (mode === "register") {
        await auth.register(name.trim(), email.trim(), password, role);
      } else {
        await auth.login(email.trim(), password, role);
      }
      navigate("/", { replace: true });
    } catch (loginError) {
      setError(errorMessage(loginError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-card__mark" aria-hidden="true">
          <ShieldCheck size={22} />
        </div>
        <p className="eyebrow">Spec2Backlog · secure demo</p>
        <h1>{mode === "login" ? "Sign in" : "Create your account"}</h1>
        <p className="auth-card__lede">
          {mode === "login"
            ? "Choose your account type, then sign in to your projects."
            : "Create a Product Owner account or a Developer account. Developers need project access assigned by a Product Owner."}
        </p>
        <div className="auth-mode-toggle" role="group" aria-label="Account action">
          <button
            type="button"
            className={mode === "login" ? "is-selected" : ""}
            aria-pressed={mode === "login"}
            onClick={() => {
              setMode("login");
              setError("");
            }}
          >
            Sign in
          </button>
          <button
            type="button"
            className={mode === "register" ? "is-selected" : ""}
            aria-pressed={mode === "register"}
            onClick={() => {
              setMode("register");
              setError("");
            }}
          >
            Create account
          </button>
        </div>
        <form className="auth-form" onSubmit={(event) => void submit(event)}>
          <fieldset className="role-choice">
            <legend>Account role</legend>
            <label className={`role-choice__option ${role === "product_owner" ? "is-selected" : ""}`.trim()}>
              <input
                type="radio"
                name="role"
                value="product_owner"
                checked={role === "product_owner"}
                onChange={() => setRole("product_owner")}
              />
              <span>
                <strong>Product Owner</strong>
                <small>Manage your projects and developer access</small>
              </span>
            </label>
            <label className={`role-choice__option ${role === "developer" ? "is-selected" : ""}`.trim()}>
              <input
                type="radio"
                name="role"
                value="developer"
                checked={role === "developer"}
                onChange={() => setRole("developer")}
              />
              <span>
                <strong>Developer</strong>
                <small>View only projects assigned to you</small>
              </span>
            </label>
          </fieldset>
          {mode === "register" && (
            <label className="field">
              <span>Name</span>
              <input
                className="input"
                autoComplete="name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                maxLength={120}
              />
            </label>
          )}
          <label className="field">
            <span>Email</span>
            <input
              className="input"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              maxLength={254}
            />
          </label>
          <label className="field">
            <span>{mode === "register" ? "Password (8+ characters)" : "Password"}</span>
            <input
              className="input"
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              minLength={mode === "register" ? 8 : undefined}
              maxLength={128}
            />
          </label>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <Button type="submit" variant="primary" block loading={busy}>
            {mode === "login" ? "Sign in" : "Create account"}
          </Button>
        </form>
      </section>
    </main>
  );
}
