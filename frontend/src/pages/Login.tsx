import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { Button } from "../components/Button";
import { ShieldCheck } from "../components/Icons";
import { errorMessage } from "../lib/errors";

export default function Login() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await auth.login(email.trim(), password);
      navigate("/", { replace: true });
    } catch (loginError) {
      setError(errorMessage(loginError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <div className="auth-shell">
        <section className="auth-story" aria-label="Spec2Backlog">
          <div className="auth-brand">
            <img src="/ey-logo-light.svg" alt="EY" />
            <span>CORTEX AI</span>
          </div>
          <div className="auth-story__copy">
            <p className="auth-story__eyebrow">SPEC2BACKLOG WORKSPACE</p>
            <h2>
              Turn requirements into <span>work that moves.</span>
            </h2>
            <p>
              Keep every decision and backlog item connected to its source specification.
            </p>
          </div>
          <div className="auth-story__foot">
            <ShieldCheck size={17} />
            <span>Secure access for your project team</span>
          </div>
        </section>
        <section className="auth-card" aria-labelledby="login-title">
          <div className="auth-card__header">
            <p className="eyebrow">WELCOME BACK</p>
            <h1 id="login-title">Sign in</h1>
            <p className="auth-card__lede">
              Use the account details provided by your administrator.
            </p>
          </div>
          <form className="auth-form" onSubmit={(event) => void submit(event)}>
            <label className="field">
              <span>Email address</span>
              <input
                className="input"
                type="email"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="name@company.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
                maxLength={254}
              />
            </label>
            <label className="field">
              <span>Password</span>
              <input
                className="input"
                type="password"
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
                maxLength={128}
              />
            </label>
            {error && <p className="auth-error" role="alert">{error}</p>}
            <Button type="submit" variant="primary" block loading={busy}>
              Sign in
            </Button>
          </form>
          <p className="auth-card__help">Need access? Contact your administrator.</p>
        </section>
      </div>
    </main>
  );
}
