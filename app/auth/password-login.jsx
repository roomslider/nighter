"use client";

import { useState } from "react";

function phoneForSupabase(value) {
  const trimmed = value.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (/^[6-9]\d{9}$/.test(digits)) return `+91${digits}`;
  if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`;
  if (/^\+\d{8,15}$/.test(trimmed)) return trimmed;
  return "";
}

export default function PasswordLogin({ supabase, onMessage }) {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  async function signIn() {
    if (!supabase || busy) return;
    const identity = identifier.trim();
    const credentials = identity.includes("@")
      ? { email: identity.toLowerCase(), password }
      : { phone: phoneForSupabase(identity), password };
    if (!credentials.email && !credentials.phone) {
      onMessage("Enter your email or a valid phone number with country code.");
      return;
    }
    if (!password) {
      onMessage("Enter your password.");
      return;
    }

    setBusy(true);
    onMessage("");
    try {
      const { error } = await supabase.auth.signInWithPassword(credentials);
      if (error) onMessage(error.message);
      else setPassword("");
    } catch (error) {
      onMessage(error.message || "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }

  function handleKeyDown(event) {
    if (event.key === "Enter") {
      event.preventDefault();
      signIn();
    }
  }

  return (
    <div className="portal-form">
      <input
        type="text"
        autoComplete="username"
        value={identifier}
        onChange={(event) => setIdentifier(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Email or mobile number"
        aria-label="Email or mobile number"
      />
      <input
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Password"
        aria-label="Password"
      />
      <button type="button" disabled={busy || !supabase} onClick={signIn}>
        {busy ? "Signing in…" : "Sign in with password"}
      </button>
    </div>
  );
}
