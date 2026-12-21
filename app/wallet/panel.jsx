"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createBrowserClient } from "@supabase/ssr";
import styles from "./wallet.module.css";

export default function WalletPanel() {
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [wallet, setWallet] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) {
      setMessage("Customer accounts are not configured yet.");
      setAuthReady(true);
      return;
    }
    const supabase = createBrowserClient(url, key);
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) setMessage("Could not load your account session.");
      setSession(data.session);
      setAuthReady(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthReady(true);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session?.access_token) return;
    let active = true;
    setBusy(true);
    fetch("/api/wallet", {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: "no-store"
    }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load your wallet.");
      if (active) setWallet(body);
    }).catch((error) => {
      if (active) setMessage(error.message || "Could not load your wallet.");
    }).finally(() => {
      if (active) setBusy(false);
    });
    return () => { active = false; };
  }, [session]);

  async function copyReferralCode() {
    try {
      await navigator.clipboard.writeText(wallet.referralCode);
      setMessage("Referral code copied.");
    } catch {
      setMessage("Could not copy the referral code. Select and copy it manually.");
    }
  }

  return (
    <main className={`portal customerTheme ${styles.walletPage}`}>
      <Link className={styles.backLink} href="/profile">← Back to profile</Link>
      <header className={styles.hero}>
        <span className={styles.kicker}>YOUR ACCOUNT</span>
        <h1>Wallet</h1>
        <p>Promotional INR store credit for your Nighters orders.</p>
      </header>
      {!authReady ? (
        <p role="status">Checking your account…</p>
      ) : !session ? (
        <section className={`portal-card ${styles.walletCard}`}>
          <p>Sign in to view your wallet.</p>
          <Link className="googleLogin" href="/login?next=%2Fwallet">Continue to sign in</Link>
        </section>
      ) : (
        <>
          {busy && <p role="status">Loading wallet…</p>}
          {message && <p className={styles.message} role="status">{message}</p>}
          {wallet && (
            <>
              <section className={`portal-card ${styles.balanceCard}`}>
                <span>Available balance</span>
                <strong>₹{wallet.balanceInr}</strong>
                <p>Credits cannot be withdrawn and cannot exceed an order’s payable total.</p>
              </section>
              <section className={`portal-card ${styles.referralCard}`}>
                <h2>Refer a friend</h2>
                <p>When a friend uses your code during their first profile setup, you both receive the same admin-configured wallet credit.</p>
                {wallet.referralCode ? (
                  <div className={styles.referralCode}>
                    <code>{wallet.referralCode}</code>
                    <button type="button" onClick={copyReferralCode}>Copy code</button>
                  </div>
                ) : (
                  <p>Complete your profile to get a referral code.</p>
                )}
              </section>
              <section className={`portal-card ${styles.activityCard}`}>
                <h2>Wallet activity</h2>
                {wallet.transactions.length ? (
                  <ul>
                    {wallet.transactions.map((entry) => (
                      <li key={entry.id}>
                        <span>
                          <strong>{entry.description}</strong>
                          <small>{new Date(entry.createdAt).toLocaleString("en-IN")}</small>
                        </span>
                        <b className={entry.amountInr > 0 ? styles.credit : styles.debit}>
                          {entry.amountInr > 0 ? "+" : "−"}₹{Math.abs(entry.amountInr)}
                        </b>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>Your referral credits and order payments will appear here.</p>
                )}
              </section>
            </>
          )}
        </>
      )}
    </main>
  );
}
