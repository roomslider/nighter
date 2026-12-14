"use client";

import { useEffect, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { useRouter } from "next/navigation";
import { landingPathForSession, safeLoginReturnPath } from "../../lib/role-routing.js";
import PasswordLogin from "../auth/password-login";
import PhoneOtpLogin from "../auth/phone-otp-login";

function getReturnPath() {
  const requested = new URLSearchParams(window.location.search).get("next");
  return safeLoginReturnPath(requested, window.location.origin);
}

export default function LoginPanel() {
  const router = useRouter();
  const [supabase, setSupabase] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [message, setMessage] = useState("");
  const [loginMethod, setLoginMethod] = useState("otp");

  function redirectSession(session, fallback = getReturnPath()) {
    if (!session) return;
    const role = session.user?.app_metadata?.role;
    const destination = new URL(fallback, window.location.origin);
    if (
      (role === "rider" && destination.pathname === "/rider") ||
      (role === "kitchen" && destination.pathname === "/kitchen")
    ) {
      router.replace(`${destination.pathname}${destination.search}${destination.hash}`);
      return;
    }
    if (role === "customer" && ["/rider", "/kitchen"].includes(destination.pathname)) {
      router.replace("/account");
      return;
    }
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
    client.auth.getSession().then(({ data, error }) => {
      if (error) setMessage("Could not check your sign-in session.");
      else redirectSession(data.session, next);
    }).catch(() => setMessage("Could not check your sign-in session."))
      .finally(() => setAuthReady(true));
  }, [router]);

  return (
    <main className="portal loginPage customerTheme phoneLoginPage">
      <section className="portal-card loginCard phoneLoginCard">
        <div className="loginBrand">
          <img src="/Gemini_Generated_Image_ro5v2rro5v2rro5v.jpeg" alt="" />
          <span className="loginEyebrow">WELCOME TO NIGHTERS</span>
        </div>
        <h1>{loginMethod === "email" ? "Sign in with email" : "Login with mobile OTP"}</h1>
        <p>{loginMethod === "email"
          ? "Rider and kitchen staff can sign in with their assigned email and password."
          : "Secure sign-in with SMS."}</p>
        {authReady && (
          loginMethod === "email" ? (
            <>
              <PasswordLogin
                supabase={supabase}
                onMessage={setMessage}
                onComplete={(session) => redirectSession(session)}
                submitLabel="Sign in with email"
              />
              <div className="customerPasswordLinks">
                <button type="button" onClick={() => { setLoginMethod("otp"); setMessage(""); }}>
                  Back to mobile OTP
                </button>
              </div>
            </>
          ) : (
            <PhoneOtpLogin
              supabase={supabase}
              onMessage={setMessage}
              onComplete={(session) => redirectSession(session)}
              onEmailLogin={() => { setLoginMethod("email"); setMessage(""); }}
            />
          )
        )}
        {message && <p role="status" className="portal-muted">{message}</p>}
      </section>
    </main>
  );
}
