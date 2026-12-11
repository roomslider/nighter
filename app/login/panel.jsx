"use client";

import { useEffect, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { useRouter } from "next/navigation";
import { landingPathForSession } from "../../lib/role-routing.js";
import GoogleLogin from "../auth/google-login";
import GoogleOneTap from "../auth/google-one-tap";
import PasswordLogin from "../auth/password-login";

function getReturnPath() {
  const requested = new URLSearchParams(window.location.search).get("next");
  return ["/", "/cart", "/checkout", "/account", "/current-order", "/profile"].includes(requested) ? requested : "/account";
}

export default function LoginPanel() {
  const router = useRouter();
  const [supabase, setSupabase] = useState(null);
  const [returnPath, setReturnPath] = useState("/account");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [oneTapEnabled, setOneTapEnabled] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState(() => typeof window !== "undefined" &&
    new URLSearchParams(window.location.hash.slice(1)).get("type") === "recovery");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [recoveryBusy, setRecoveryBusy] = useState(false);

  useEffect(() => {
    const next = getReturnPath();
    const isRecoveryRedirect = new URLSearchParams(window.location.hash.slice(1)).get("type") === "recovery";
    setReturnPath(next);

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) {
      setMessage("Customer sign-in is not configured yet.");
      return;
    }

    const client = createBrowserClient(url, key);
    setSupabase(client);
    client.auth.getSession().then(({ data, error }) => {
      if (error) {
        setMessage("Could not check your sign-in session.");
        setOneTapEnabled(!isRecoveryRedirect);
        return;
      }
      if (isRecoveryRedirect) {
        setRecoveryMode(true);
        setOneTapEnabled(false);
      } else if (data.session) {
        router.replace(landingPathForSession(data.session, next));
      } else {
        setOneTapEnabled(true);
      }
    });
    const { data: listener } = client.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" || isRecoveryRedirect) {
        setRecoveryMode(true);
        setOneTapEnabled(false);
      } else if (session) {
        setOneTapEnabled(false);
        router.replace(landingPathForSession(session, next));
      }
    });
    return () => listener.subscription.unsubscribe();
  }, [router]);

  async function sendSignInLink(event) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setMessage("");
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: {
        emailRedirectTo: `${window.location.origin}/login?next=${encodeURIComponent(returnPath)}`
      }
    });
    setMessage(error ? error.message : "Check your email for the secure sign-in link.");
    setBusy(false);
  }

  async function updatePassword(event) {
    event.preventDefault();
    if (!supabase || recoveryBusy) return;
    if (newPassword.length < 6) {
      setMessage("Use a password with at least 6 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setMessage("The passwords do not match.");
      return;
    }

    setRecoveryBusy(true);
    setMessage("");
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
      setNewPassword("");
      setConfirmPassword("");
      if (data.session) {
        router.replace(landingPathForSession(data.session, returnPath));
      } else {
        setRecoveryMode(false);
        setMessage("Password updated. Sign in with your new password.");
      }
    } catch (error) {
      setMessage(error.message || "Could not update your password.");
    } finally {
      setRecoveryBusy(false);
    }
  }

  return (
    <main className="portal loginPage customerTheme">
      <GoogleOneTap supabase={supabase} enabled={oneTapEnabled && !recoveryMode} onMessage={setMessage} />
      <section className="portal-card loginCard">
        <div className="loginBrand">
          <img src="/Gemini_Generated_Image_ro5v2rro5v2rro5v.jpeg" alt="" />
          <span className="loginEyebrow">WELCOME TO NIGHTERS</span>
        </div>
        {recoveryMode ? (
          <>
            <h1>Set a new password</h1>
            <p>Choose a new password for your Nighters account.</p>
            <form className="portal-form recoveryForm" onSubmit={updatePassword}>
              <div className="customerPasswordField">
                <input
                  type={showNewPassword ? "text" : "password"}
                  autoComplete="new-password"
                  minLength={6}
                  required
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  placeholder="New password"
                  aria-label="New password"
                />
                <button
                  type="button"
                  className="passwordVisibilityButton"
                  onClick={() => setShowNewPassword((visible) => !visible)}
                  aria-label={showNewPassword ? "Hide password" : "Show password"}
                  aria-pressed={showNewPassword}
                >
                  {showNewPassword ? "Hide" : "Show"}
                </button>
              </div>
              <input
                type={showNewPassword ? "text" : "password"}
                autoComplete="new-password"
                minLength={6}
                required
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="Confirm new password"
                aria-label="Confirm new password"
              />
              <button type="submit" disabled={recoveryBusy || !supabase}>
                {recoveryBusy ? "Updating…" : "Update password"}
              </button>
            </form>
          </>
        ) : (
          <>
            <h1>Sign in or create an account</h1>
            <p>Choose your Google account when prompted, or sign in with your email or mobile number.</p>
            <GoogleLogin
              supabase={supabase}
              onMessage={setMessage}
              redirectTo={typeof window !== "undefined"
                ? `${window.location.origin}/login?next=${encodeURIComponent(returnPath)}`
                : undefined}
            />
            <div className="loginDivider"><span>or use email or mobile</span></div>
            <PasswordLogin
              supabase={supabase}
              onMessage={setMessage}
              customerMode
              redirectTo={typeof window !== "undefined"
                ? `${window.location.origin}/login?next=${encodeURIComponent(returnPath)}`
                : undefined}
            />
            <details className="loginMagicLink">
              <summary>Prefer a secure email link?</summary>
              <form className="portal-form" onSubmit={sendSignInLink}>
                <input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Email for a sign-in link" aria-label="Email for a sign-in link" />
                <button type="submit" disabled={busy || !supabase}>{busy ? "Sending…" : "Send sign-in link"}</button>
              </form>
            </details>
          </>
        )}
        {message && <p role="status" className="portal-muted">{message}</p>}
      </section>
    </main>
  );
}
