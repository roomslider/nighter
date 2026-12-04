"use client";

import { useEffect, useState } from "react";
import Script from "next/script";

async function createNonce() {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(nonce));
  const hashedNonce = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return { nonce, hashedNonce };
}

export default function GoogleOneTap({ supabase, enabled, onMessage, onUnavailable }) {
  const [scriptReady, setScriptReady] = useState(false);
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

  useEffect(() => {
    if (!enabled || !supabase || !clientId || !scriptReady || !window.google?.accounts?.id) return undefined;
    let active = true;

    async function initialize() {
      const { nonce, hashedNonce } = await createNonce();
      if (!active) return;

      window.google.accounts.id.initialize({
        client_id: clientId,
        nonce: hashedNonce,
        context: "signin",
        auto_select: false,
        use_fedcm_for_prompt: true,
        callback: async (response) => {
          if (!active || typeof response?.credential !== "string") return;
          try {
            const { error } = await supabase.auth.signInWithIdToken({
              provider: "google",
              token: response.credential,
              nonce
            });
            if (error) throw error;
          } catch (error) {
            console.error("Google One Tap sign-in failed:", error.message);
            onMessage?.("Google sign-in failed. Please use the sign-in button.");
            onUnavailable?.();
          }
        }
      });

      window.google.accounts.id.prompt((notification) => {
        if (active && (notification.isNotDisplayed() || notification.isSkippedMoment())) {
          onUnavailable?.();
        }
      });
    }

    initialize().catch((error) => {
      if (!active) return;
      console.error("Could not initialize Google One Tap:", error.message);
      onUnavailable?.();
    });

    return () => {
      active = false;
      window.google?.accounts?.id?.cancel();
    };
  }, [clientId, enabled, onMessage, onUnavailable, scriptReady, supabase]);

  if (!enabled || !clientId) return null;

  return (
    <Script
      src="https://accounts.google.com/gsi/client"
      strategy="afterInteractive"
      onReady={() => setScriptReady(true)}
      onError={() => {
        console.error("Could not load Google Identity Services.");
        onUnavailable?.();
      }}
    />
  );
}
