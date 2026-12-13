"use client";

import { useState } from "react";
import styles from "./phone-otp-form.module.css";

function getRedirectTo() {
  const requested = new URLSearchParams(window.location.search).get("next");
  const next = requested === "/cart?checkout=1"
    ? requested
    : ["/", "/cart", "/checkout", "/account", "/current-order", "/profile"].includes(requested)
      ? requested
      : "/account";
  return `${window.location.origin}/login?next=${encodeURIComponent(next)}`;
}

export default function GoogleLogin({ supabase, onMessage, disabled = false }) {
  const [busy, setBusy] = useState(false);

  async function signInWithGoogle() {
    if (!supabase || busy || disabled) return;
    setBusy(true);
    onMessage("");
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: getRedirectTo() }
      });
      if (error) throw error;
    } catch (error) {
      onMessage(error.message || "Google sign-in could not be started.");
      setBusy(false);
    }
  }

  return (
    <>
      <div className={styles.oauthDivider} aria-hidden="true"><span>or</span></div>
      <button
        type="button"
        className={styles.googleButton}
        aria-label="Continue with Google"
        title="Continue with Google"
        disabled={!supabase || busy || disabled}
        onClick={signInWithGoogle}
      >
        <svg className={styles.googleIcon} viewBox="0 0 48 48" aria-hidden="true">
          <path fill="#4285F4" d="M43.6 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11.1c-.5 2.7-2 5-4.3 6.5v5.3h7c4.1-3.8 6.5-9.4 6.5-15.8Z" />
          <path fill="#34A853" d="M24 44c5.9 0 10.8-2 14.4-5.5l-7-5.3c-1.9 1.3-4.4 2.1-7.4 2.1-5.7 0-10.5-3.8-12.2-9l-7.2 5.6C8.5 39.1 15.6 44 24 44Z" />
          <path fill="#FBBC05" d="M11.8 26.3c-.4-1.2-.7-2.5-.7-3.8s.2-2.6.7-3.8v-5.6H4.6C3.1 16.1 2.2 19.2 2.2 22.5s.9 6.4 2.4 9.4z" />
          <path fill="#EA4335" d="M24 9.5c3.2 0 6 .9 8.3 3.1l6.2-6.2C34.8 3.1 29.9 1 24 1 15.6 1 8.5 5.9 4.6 13.1l7.2 5.6c1.7-5.2 6.5-9.2 12.2-9.2Z" />
        </svg>
      </button>
    </>
  );
}
