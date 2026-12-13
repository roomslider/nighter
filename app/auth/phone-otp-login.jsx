"use client";

import { useState } from "react";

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
        <form onSubmit={verifyCode}>
          <label htmlFor="customer-phone-otp">Six-digit OTP</label>
          <p>Enter the code sent to {sentTo}.</p>
          <input
            id="customer-phone-otp"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
            placeholder="Enter OTP"
          />
          <button type="submit" disabled={busy || !supabase}>
            {busy ? "Verifying…" : "Verify and continue"}
          </button>
          <button type="button" className="phoneOtpResend" disabled={busy} onClick={() => {
            setSentTo("");
            setCode("");
            setVerifiedSession(null);
            onMessage("");
          }}>
            Change phone number
          </button>
        </form>
      )}
      <small>OTP expires in 5 minutes. You can request another code after 60 seconds.</small>
    </div>
  );
}
