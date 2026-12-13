"use client";

import { useEffect, useRef, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { useRouter } from "next/navigation";
import { landingPathForSession } from "../../lib/role-routing.js";
import PhoneOtpLogin from "../auth/phone-otp-login";

function getReturnPath() {
  const requested = new URLSearchParams(window.location.search).get("next");
  if (requested === "/cart?checkout=1") return requested;
  return ["/", "/cart", "/checkout", "/account", "/current-order", "/profile"].includes(requested)
    ? requested
    : "/account";
}

export default function LoginPanel() {
  const router = useRouter();
  const [supabase, setSupabase] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [message, setMessage] = useState("");
  const redirectStarted = useRef(false);

  function redirectSession(session, fallback = getReturnPath()) {
    if (!session || redirectStarted.current) return;
    redirectStarted.current = true;
    router.replace(landingPathForSession(session, fallback));
  }

  useEffect(() => {
    const next = getReturnPath();
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) {
      setMessage("Customer sign-in is not configured yet.");
      setAuthReady(true);
      return undefined;
    }

    const client = createBrowserClient(url, key);
    setSupabase(client);
    const { data: authListener } = client.auth.onAuthStateChange((_event, session) => {
      redirectSession(session, next);
    });
    client.auth.getSession().then(({ data, error }) => {
      if (error) setMessage("Could not check your sign-in session.");
      else redirectSession(data.session, next);
    }).catch(() => setMessage("Could not check your sign-in session."))
      .finally(() => setAuthReady(true));
    return () => authListener.subscription.unsubscribe();
  }, [router]);

  return (
    <main className="portal loginPage customerTheme phoneLoginPage">
      <section className="portal-card loginCard phoneLoginCard">
        <div className="loginBrand">
          <img src="/Gemini_Generated_Image_ro5v2rro5v2rro5v.jpeg" alt="" />
          <span className="loginEyebrow">WELCOME TO NIGHTERS</span>
        </div>
        <h1>Login with mobile OTP</h1>
        <p>Secure sign-in with SMS.</p>
        {authReady && (
          <PhoneOtpLogin
            supabase={supabase}
            onMessage={setMessage}
            onComplete={(session) => redirectSession(session)}
          />
        )}
        {message && <p role="status" className="portal-muted">{message}</p>}
      </section>
    </main>
  );
}
