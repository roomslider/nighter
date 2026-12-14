"use client";

import { useState } from "react";

export default function PasswordLogin({
  supabase,
  onMessage,
  onComplete,
  submitLabel = "Sign in with password",
  customerMode = false,
  redirectTo
}) {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [mode, setMode] = useState("signin");
  const [busy, setBusy] = useState(false);

  async function signIn() {
    if (!supabase || busy) return;
    const identity = identifier.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identity)) {
      onMessage("Enter a valid email address.");
      return;
    }
    if (!password) {
      onMessage("Enter your password.");
      return;
    }

    setBusy(true);
    onMessage("");
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: identity.toLowerCase(),
        password
      });
      if (error) {
        onMessage(error.message.toLowerCase().includes("invalid login credentials")
          ? "Email or password is incorrect. If this account was created with OTP, use Forgot password to set a password first."
          : error.message);
      } else {
        setPassword("");
        onComplete?.(data.session);
      }
    } catch (error) {
      onMessage(error.message || "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }

  async function signUp() {
    if (!supabase || busy) return;
    const email = identifier.trim().toLowerCase();
    if (!email.includes("@")) {
      onMessage("Enter an email address to create a new account.");
      return;
    }
    if (password.length < 6) {
      onMessage("Use a password with at least 6 characters.");
      return;
    }
    if (password !== confirmPassword) {
      onMessage("The passwords do not match.");
      return;
    }

    setBusy(true);
    onMessage("");
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: redirectTo }
      });
      if (error) {
        const message = error.message.toLowerCase();
        onMessage(message.includes("already registered") || message.includes("already exists")
          ? "This email already has an account. Sign in or use Forgot password to set a password."
          : error.message);
      } else if (data.user?.identities?.length === 0) {
        onMessage("This email already has an account. Sign in or use Forgot password to set a password.");
        setMode("signin");
        setPassword("");
        setConfirmPassword("");
      } else if (data.session) {
        onMessage("Account created. Signing you in…");
        setPassword("");
        setConfirmPassword("");
      } else {
        onMessage("Email confirmation is enabled in Supabase. Confirm your email, then sign in. Turn off Confirm email in Supabase Auth settings to skip confirmation.");
        setMode("signin");
        setPassword("");
        setConfirmPassword("");
      }
    } catch (error) {
      onMessage(error.message || "Could not create your account.");
    } finally {
      setBusy(false);
    }
  }

  async function resetPassword() {
    if (!supabase || busy) return;
    const email = identifier.trim().toLowerCase();
    if (!email.includes("@")) {
      onMessage("Enter the email address linked to your account.");
      return;
    }

    setBusy(true);
    onMessage("");
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
      if (error) onMessage(error.message);
      else onMessage("If an account exists for this email, a password reset link is on its way.");
    } catch (error) {
      onMessage(error.message || "Could not send a password reset link.");
    } finally {
      setBusy(false);
    }
  }

  function handleKeyDown(event) {
    if (event.key === "Enter") {
      event.preventDefault();
      if (mode === "signup") signUp();
      else signIn();
    }
  }

  if (customerMode) {
    return (
      <div className="portal-form customerPasswordForm">
        <input
          type="email"
          autoComplete="email"
          required
          value={identifier}
          onChange={(event) => setIdentifier(event.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Email address"
          aria-label="Email address"
        />
        <div className="customerPasswordField">
          <input
            type={showPassword ? "text" : "password"}
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            minLength={mode === "signup" ? 6 : undefined}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Password"
            aria-label="Password"
          />
          <button
            type="button"
            className="passwordVisibilityButton"
            onClick={() => setShowPassword((visible) => !visible)}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
          >
            {showPassword
              ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 10.7a2 2 0 0 0 2.7 2.7" /><path d="M9.9 5.2A10.7 10.7 0 0 1 12 5c5.2 0 8.8 4.5 9.5 6.1a1.8 1.8 0 0 1 0 1.8 13 13 0 0 1-3.1 3.8M6.2 6.3a13.3 13.3 0 0 0-3.7 4.8 1.8 1.8 0 0 0 0 1.8C3.2 14.5 6.8 19 12 19c.9 0 1.7-.1 2.5-.4" /></svg>
              : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.2-6 9.5-6 9.5 6 9.5 6-3.2 6-9.5 6-9.5-6-9.5-6Z" /><circle cx="12" cy="12" r="2.5" /></svg>}
          </button>
        </div>
        {mode === "signup" && (
          <input
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            minLength={6}
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Confirm password"
            aria-label="Confirm password"
          />
        )}
        <button
          type="button"
          disabled={busy || !supabase}
          onClick={mode === "signup" ? signUp : signIn}
        >
          {busy ? "Please wait…" : mode === "signup" ? "Create account" : "Sign in with password"}
        </button>
        <div className="customerPasswordLinks">
          {mode === "signin" && (
            <button type="button" disabled={busy || !supabase} onClick={resetPassword}>
              Forgot password?
            </button>
          )}
          <button
            type="button"
            disabled={busy || !supabase}
            onClick={() => {
              setMode((current) => current === "signin" ? "signup" : "signin");
              setPassword("");
              setConfirmPassword("");
              onMessage("");
            }}
          >
            {mode === "signup" ? "Already have an account? Sign in" : "New to Nighters? Create account"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="portal-form">
      <input
        type="email"
        autoComplete="email"
        required
        value={identifier}
        onChange={(event) => setIdentifier(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Email address"
        aria-label="Email address"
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
        {busy ? "Signing in…" : submitLabel}
      </button>
    </div>
  );
}
