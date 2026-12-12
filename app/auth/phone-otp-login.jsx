"use client";

import { useState } from "react";

function normalizeIndianPhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  const local = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(local) ? `+91${local}` : "";
}

export default function PhoneOtpLogin({ supabase, onMessage }) {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState("");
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
      onMessage(`A sign-in code was sent to ${normalized}.`);
    } catch (error) {
      onMessage(error.message || "Could not send a phone verification code.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(event) {
    event.preventDefault();
    if (!supabase || busy || !sentTo) return;
    if (!/^\d{4,8}$/.test(code.trim())) {
      onMessage("Enter the verification code from your SMS.");
      return;
    }
    setBusy(true);
    onMessage("");
    try {
      const { error } = await supabase.auth.verifyOtp({
        phone: sentTo,
        token: code.trim(),
        type: "sms"
      });
      if (error) throw error;
      onMessage("Phone verified. Continuing to your order…");
    } catch (error) {
      onMessage(error.message || "That verification code could not be verified.");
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
            {busy ? "Sending code…" : "Send verification code"}
          </button>
        </>
      ) : (
        <form onSubmit={verifyCode}>
          <label htmlFor="customer-phone-otp">Verification code</label>
          <p>Enter the SMS code sent to {sentTo}.</p>
          <input
            id="customer-phone-otp"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={8}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 8))}
            placeholder="SMS verification code"
          />
          <button type="submit" disabled={busy || !supabase}>
            {busy ? "Verifying…" : "Verify and continue"}
          </button>
          <button type="button" className="phoneOtpResend" disabled={busy} onClick={() => {
            setSentTo("");
            setCode("");
            onMessage("");
          }}>
            Change phone number
          </button>
        </form>
      )}
      <small>Phone sign-in requires the Supabase Phone provider and an SMS provider to be enabled.</small>
    </div>
  );
}
