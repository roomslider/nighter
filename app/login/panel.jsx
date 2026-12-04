"use client";

import { useEffect, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { useRouter } from "next/navigation";
import { landingPathForSession } from "../../lib/role-routing.js";
import GoogleLogin from "../auth/google-login";
import PasswordLogin from "../auth/password-login";

function getReturnPath() {
  const requested = new URLSearchParams(window.location.search).get("next");
  return ["/", "/cart", "/account", "/current-order", "/profile"].includes(requested) ? requested : "/account";
}

export default function LoginPanel() {
  const router = useRouter();
  const [supabase, setSupabase] = useState(null);
  const [returnPath, setReturnPath] = useState("/account");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const next = getReturnPath();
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
        return;
      }
      if (data.session) router.replace(landingPathForSession(data.session, next));
    });
    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      if (session) router.replace(landingPathForSession(session, next));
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

  return (
    <main className="portal loginPage">
      <section className="portal-card loginCard">
        <span className="loginEyebrow">WELCOME TO NIGHTERS</span>
        <h1>Sign in</h1>
        <p>Sign in to continue. We’ll take you back to where you left off.</p>
        <GoogleLogin
          supabase={supabase}
          onMessage={setMessage}
          redirectTo={typeof window !== "undefined"
            ? `${window.location.origin}/login?next=${encodeURIComponent(returnPath)}`
            : undefined}
        />
        <div className="loginDivider"><span>or</span></div>
        <PasswordLogin supabase={supabase} onMessage={setMessage} />
        <form className="portal-form loginMagicLink" onSubmit={sendSignInLink}>
          <input type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Email for a sign-in link" aria-label="Email for a sign-in link" />
          <button type="submit" disabled={busy || !supabase}>{busy ? "Sending…" : "Send sign-in link"}</button>
        </form>
        {message && <p role="status" className="portal-muted">{message}</p>}
      </section>
    </main>
  );
}
