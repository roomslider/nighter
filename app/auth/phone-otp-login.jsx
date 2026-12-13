"use client";

/* From Uiverse.io by reshades - https://uiverse.io/reshades/pink-bobcat-64 */
/* MIT License, Copyright (c) reshades (Lunar) */

import { useRef, useState } from "react";
import styles from "./phone-otp-form.module.css";

function normalizeIndianPhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  const local = digits.length === 12 && digits.startsWith("91")
    ? digits.slice(2)
    : digits;
  return /^[6-9]\d{9}$/.test(local) ? `+91${local}` : "";
}

export default function PhoneOtpLogin({ supabase, onMessage, onComplete }) {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [verifiedSession, setVerifiedSession] = useState(null);
  const [busy, setBusy] = useState(false);
  const otpInputs = useRef([]);

  function updateOtpDigit(index, value) {
    const digits = value.replace(/\D/g, "");
    if (digits.length > 1) {
      const pasted = digits.slice(0, 6);
      setCode(pasted);
      otpInputs.current[Math.min(pasted.length, 5)]?.focus();
      return;
    }

    const digit = digits.slice(-1);
    setCode((current) => {
      const next = Array.from({ length: 6 }, (_, position) => current[position] || "");
      next[index] = digit;
      return next.join("");
    });
    if (digit && index < 5) otpInputs.current[index + 1]?.focus();
  }

  function handleOtpPaste(event) {
    const pasted = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!pasted) return;
    event.preventDefault();
    setCode(pasted);
    otpInputs.current[Math.min(pasted.length, 5)]?.focus();
  }

  function handleOtpKeyDown(index, event) {
    if (event.key === "Backspace" && !code[index] && index > 0) {
      otpInputs.current[index - 1]?.focus();
    } else if (event.key === "ArrowLeft" && index > 0) {
      otpInputs.current[index - 1]?.focus();
    } else if (event.key === "ArrowRight" && index < 5) {
      otpInputs.current[index + 1]?.focus();
    }
  }

  async function sendCode() {
    if (!supabase || busy) return;
    const normalized = normalizeIndianPhone(phone);
    if (!normalized) {
      onMessage("Enter a valid 10-digit Indian mobile number.");
      return;
    }

    setBusy(true);
    onMessage("");
    try {
      const { error } = await supabase.auth.signInWithOtp({
        phone: normalized,
        options: { shouldCreateUser: true }
      });
      if (error) throw error;
      setPhone(normalized.slice(3));
      setSentTo(normalized);
      onMessage(`A six-digit sign-in code was sent to ${normalized}.`);
    } catch (error) {
      onMessage(error.message || "Could not send a sign-in code.");
    } finally {
      setBusy(false);
    }
  }

  async function finishLogin(session) {
    const profileResponse = await fetch("/api/profile/phone", {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`
      },
      body: JSON.stringify({ phone: sentTo })
    });
    const profileBody = await profileResponse.json();
    if (!profileResponse.ok) {
      setVerifiedSession(session);
      throw new Error(profileBody.error || "Your number could not be saved to your profile.");
    }
    onMessage("Phone verified. Continuing…");
    onComplete(session);
  }

  async function verifyCode(event) {
    event.preventDefault();
    if (!supabase || busy || !sentTo) return;
    const token = code.trim();
    if (!/^\d{6}$/.test(token)) {
      onMessage("Enter the six-digit code from your SMS.");
      return;
    }

    setBusy(true);
    onMessage("");
    try {
      const response = await fetch("/api/auth/verify-phone", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: sentTo, otp: token })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "That code could not be verified.");

      const { data, error } = await supabase.auth.setSession(body.session);
      if (error || !data.session) throw error || new Error("Could not start your sign-in session.");
      setVerifiedSession(data.session);
      await finishLogin(data.session);
    } catch (error) {
      onMessage(error.message || "That code could not be verified.");
    } finally {
      setBusy(false);
    }
  }

  async function retryProfileSave() {
    if (!verifiedSession || busy) return;
    setBusy(true);
    onMessage("");
    try {
      await finishLogin(verifiedSession);
    } catch (error) {
      onMessage(error.message || "Your number could not be saved to your profile.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="portal-form phoneOtpForm">
      {!sentTo ? (
        <>
          <label htmlFor="customer-phone">Mobile number</label>
          <div className="phoneOtpInput">
            <span>+91</span>
            <input
              id="customer-phone"
              type="tel"
              autoComplete="tel-national"
              inputMode="numeric"
              maxLength={10}
              value={phone}
              onChange={(event) => setPhone(event.target.value.replace(/\D/g, "").slice(-10))}
              placeholder="10-digit mobile number"
            />
          </div>
          <button type="button" disabled={busy || !supabase} onClick={sendCode}>
            {busy ? "Sending code…" : "Send OTP"}
          </button>
        </>
      ) : verifiedSession ? (
        <button type="button" disabled={busy} onClick={retryProfileSave}>
          {busy ? "Saving profile…" : "Retry saving phone and continue"}
        </button>
      ) : (
        <form className={styles.verificationForm} onSubmit={verifyCode}>
          <svg className={styles.svg} viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <path
              className={styles.svgPath}
              d="M56.8,-23.9C61.7,-3.2,45.7,18.8,26.5,31.7C7.2,44.6,-15.2,48.2,-35.5,36.5C-55.8,24.7,-73.9,-2.6,-67.6,-25.2C-61.3,-47.7,-30.6,-65.6,-2.4,-64.8C25.9,-64.1,51.8,-44.7,56.8,-23.9Z"
              transform="translate(100 100)"
            />
          </svg>
          <div className={styles.content}>
            <p className={styles.title}>OTP Verification</p>
            <p className={styles.description}>Enter the six-digit code sent to {sentTo}.</p>
            <div className={styles.inp} role="group" aria-label="Six-digit verification code">
              {Array.from({ length: 6 }, (_, index) => (
                <input
                  key={index}
                  ref={(element) => { otpInputs.current[index] = element; }}
                  className={styles.input}
                  type="text"
                  inputMode="numeric"
                  autoComplete={index === 0 ? "one-time-code" : "off"}
                  maxLength={6}
                  value={code[index] || ""}
                  aria-label={`OTP digit ${index + 1}`}
                  placeholder=" "
                  onChange={(event) => updateOtpDigit(index, event.target.value)}
                  onKeyDown={(event) => handleOtpKeyDown(index, event)}
                  onPaste={handleOtpPaste}
                />
              ))}
            </div>
            <button type="submit" className={styles.verifyButton} disabled={busy || !supabase}>
              {busy ? "Verifying…" : "Verify"}
            </button>
            <button
              type="button"
              className={styles.changePhone}
              disabled={busy}
              onClick={() => {
                setSentTo("");
                setCode("");
                setVerifiedSession(null);
                onMessage("");
              }}
            >
              Change phone number
            </button>
          </div>
        </form>
      )}
      <small>OTP expires in 5 minutes. You can request another code after 60 seconds.</small>
    </div>
  );
}
