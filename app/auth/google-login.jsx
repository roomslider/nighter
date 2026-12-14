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

export default function GoogleLogin({ supabase, onMessage, disabled = false, onEmailLogin }) {
  const [busy, setBusy] = useState(false);

  async function signInWithProvider(provider, providerName) {
    if (!supabase || busy || disabled) return;
    setBusy(true);
    onMessage("");
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider,
        options: { redirectTo: getRedirectTo() }
      });
      if (error) throw error;
    } catch (error) {
      onMessage(error.message || `${providerName} sign-in could not be started.`);
      setBusy(false);
    }
  }

  return (
    <>
      <div className={styles.oauthDivider} aria-hidden="true"><span>or continue with</span></div>
      <div className={styles.oauthButtons}>
        {onEmailLogin && (
          <button
            type="button"
            className={styles.socialButton}
            aria-label="Sign in with email"
            title="Email login"
            disabled={disabled}
            onClick={onEmailLogin}
          >
            <svg className={styles.socialIcon} viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <rect x="3" y="5" width="18" height="14" rx="2" stroke="currentColor" strokeWidth="1.8" />
              <path d="m4 7 8 6 8-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}
        <button
          type="button"
          className={styles.socialButton}
          aria-label="Continue with Google"
          title="Continue with Google"
          disabled={!supabase || busy || disabled}
          onClick={() => signInWithProvider("google", "Google")}
        >
          <svg className={styles.socialIcon} viewBox="0 0 48 48" aria-hidden="true">
            <path fill="#4285F4" d="M43.6 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11.1c-.5 2.7-2 5-4.3 6.5v5.3h7c4.1-3.8 6.5-9.4 6.5-15.8Z" />
            <path fill="#34A853" d="M24 44c5.9 0 10.8-2 14.4-5.5l-7-5.3c-1.9 1.3-4.4 2.1-7.4 2.1-5.7 0-10.5-3.8-12.2-9l-7.2 5.6C8.5 39.1 15.6 44 24 44Z" />
            <path fill="#FBBC05" d="M11.8 26.3c-.4-1.2-.7-2.5-.7-3.8s.2-2.6.7-3.8v-5.6H4.6C3.1 16.1 2.2 19.2 2.2 22.5s.9 6.4 2.4 9.4z" />
            <path fill="#EA4335" d="M24 9.5c3.2 0 6 .9 8.3 3.1l6.2-6.2C34.8 3.1 29.9 1 24 1 15.6 1 8.5 5.9 4.6 13.1l7.2 5.6c1.7-5.2 6.5-9.2 12.2-9.2Z" />
          </svg>
        </button>
        <button
          type="button"
          className={styles.socialButton}
          aria-label="Continue with Spotify"
          title="Continue with Spotify"
          disabled={!supabase || busy || disabled}
          onClick={() => signInWithProvider("spotify", "Spotify")}
        >
          <svg className={styles.socialIcon} viewBox="0 0 48 48" aria-hidden="true">
            <circle cx="24" cy="24" r="22" fill="#1ED760" />
            <path d="M11 18c9-2.8 18.5-.9 25 3" fill="none" stroke="#101510" strokeLinecap="round" strokeWidth="3.6" />
            <path d="M13 24c7.2-2 15.2-.6 21 2.7" fill="none" stroke="#101510" strokeLinecap="round" strokeWidth="3.1" />
            <path d="M15 30c5.6-1.4 11.6-.4 16.2 2.2" fill="none" stroke="#101510" strokeLinecap="round" strokeWidth="2.7" />
          </svg>
        </button>
      </div>
    </>
  );
}
