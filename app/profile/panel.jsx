"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createBrowserClient } from "@supabase/ssr";
import styles from "./profile.module.css";

const ADDRESS_TYPES = [
  ["home", "Home"],
  ["office", "Office"],
  ["college", "College"],
  ["pg", "PG"],
  ["hostel", "Hostel"],
  ["other", "Other"]
];
const EMPTY_ADDRESS = { type: "home", label: "Home", flatRoom: "", area: "", landmark: "" };
const EMPTY_PROFILE = { username: "", fullName: "", phone: "", age: "", addresses: [EMPTY_ADDRESS] };

export default function ProfilePanel() {
  const [supabase, setSupabase] = useState(null);
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState(EMPTY_PROFILE);
  const [profileReady, setProfileReady] = useState(false);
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

    const client = createBrowserClient(url, key);
    setSupabase(client);
    client.auth.getSession().then(({ data, error }) => {
      if (error) setMessage("Could not load your account session.");
      setSession(data.session);
      setAuthReady(true);
    });
    const { data: listener } = client.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthReady(true);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session?.access_token) {
      setProfileReady(Boolean(authReady));
      return;
    }
    setProfileReady(false);
    let active = true;
    fetch("/api/profile", {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: "no-store"
    }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load profile.");
      if (active) {
        setProfile({
          username: body.profile?.username || "",
          fullName: body.profile?.full_name || body.account.name || "",
          phone: body.profile?.phone || body.account.phone || "",
          age: body.profile?.age ?? "",
          addresses: body.profile?.addresses?.length
            ? body.profile.addresses.map((address) => ({
              ...address,
              flatRoom: address.flatRoom || "",
              area: address.area || address.address || "",
              landmark: ""
            }))
            : [{ ...EMPTY_ADDRESS }]
        });
      }
    }).catch((error) => {
      if (active) setMessage(error.message);
    }).finally(() => {
      if (active) setProfileReady(true);
    });
    return () => { active = false; };
  }, [authReady, session]);

  async function signOut() {
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) setMessage(error.message);
  }

  async function saveProfile(event) {
    event.preventDefault();
    if (!session?.access_token) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/profile", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify(profile)
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not save profile.");
      setProfile({
        username: body.profile.username,
        fullName: body.profile.full_name,
        phone: body.profile.phone,
        age: body.profile.age ?? "",
        addresses: body.profile.addresses
      });
      setMessage("Profile saved.");
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBusy(false);
    }
  }

  function updateAddress(index, field, value) {
    setProfile((current) => ({
      ...current,
      addresses: current.addresses.map((address, addressIndex) => {
        if (addressIndex !== index) return address;
        const updated = { ...address, [field]: value };
        if (field === "type") {
          updated.label = value === "other"
            ? ""
            : ADDRESS_TYPES.find(([type]) => type === value)?.[1] || "Home";
        }
        if (["type", "label", "flatRoom", "area"].includes(field)) {
          updated.latitude = null;
          updated.longitude = null;
        }
        return updated;
      })
    }));
  }

  function addAddress() {
    setProfile((current) => current.addresses.length >= 8
      ? current
      : { ...current, addresses: [...current.addresses, { ...EMPTY_ADDRESS }] });
  }

  function removeAddress(index) {
    setProfile((current) => current.addresses.length <= 1
      ? current
      : { ...current, addresses: current.addresses.filter((_, addressIndex) => addressIndex !== index) });
  }

  return (
    <main className="portal">
      <Link href="/">← Back to Nighters</Link>
      <h1>My profile</h1>
      {!authReady ? (
        <p className="portal-muted" role="status">Checking your account…</p>
      ) : !session ? (
        <section className="portal-card">
          <p>Sign in to view and edit your profile.</p>
          <Link className="googleLogin" href="/login?next=%2Fprofile">Continue to sign in</Link>
        </section>
      ) : (
        <>
          <div className="portal-row">
            <span>{profile.username ? `@${profile.username}` : "Signed in"}</span>
            <button onClick={signOut}>Sign out</button>
          </div>
          {!profileReady ? (
            <p className="portal-muted" role="status">Loading your profile…</p>
          ) : (
            <section className="portal-card">
              <form className="portal-form" onSubmit={saveProfile}>
                <input required autoComplete="name" minLength={2} maxLength={80} value={profile.fullName} onChange={(event) => setProfile({ ...profile, fullName: event.target.value })} placeholder="Full name" aria-label="Full name" />
                <input required type="tel" inputMode="tel" autoComplete="tel" value={profile.phone} onChange={(event) => setProfile({ ...profile, phone: event.target.value })} placeholder="10-digit mobile number" aria-label="Mobile number" />
                <input required autoComplete="username" autoCapitalize="none" spellCheck="false" minLength={3} maxLength={30} pattern="[a-zA-Z0-9][a-zA-Z0-9._-]*" value={profile.username} onChange={(event) => setProfile({ ...profile, username: event.target.value.toLowerCase() })} placeholder="Unique username" aria-label="Unique username" />
                <p className={styles.usernameHint}>Usernames must be unique; use 3–30 letters, numbers, dots, hyphens or underscores.</p>
                <input type="number" min="13" max="120" value={profile.age} onChange={(event) => setProfile({ ...profile, age: event.target.value })} placeholder="Age" aria-label="Age" />
                <section className={styles.addressSection} aria-labelledby="saved-addresses-title">
                  <div className={styles.addressHeader}>
                    <div>
                      <h2 id="saved-addresses-title">Saved addresses</h2>
                      <p className="portal-muted">Save places such as home, office, college, PG or hostel.</p>
                    </div>
                    <button type="button" onClick={addAddress} disabled={profile.addresses.length >= 8}>Add address</button>
                  </div>
                  {profile.addresses.map((address, index) => (
                    <fieldset className={styles.addressCard} key={index}>
                      <legend>Address {index + 1}</legend>
                      <div className={styles.addressFields}>
                        <label>
                          Address type
                          <select required value={address.type} onChange={(event) => updateAddress(index, "type", event.target.value)}>
                            {ADDRESS_TYPES.map(([type, label]) => <option value={type} key={type}>{label}</option>)}
                          </select>
                        </label>
                        {address.type === "other" && (
                          <label>
                            Custom label
                            <input required maxLength={40} value={address.label === "Other" ? "" : address.label} onChange={(event) => updateAddress(index, "label", event.target.value)} placeholder="e.g. Parents' home" />
                          </label>
                        )}
                        <label>
                          Flat / room number (optional)
                          <input maxLength={120} value={address.flatRoom} onChange={(event) => updateAddress(index, "flatRoom", event.target.value)} placeholder="Flat 12, Room 4" />
                        </label>
                        <label>
                          Area / colony / hostel
                          <input required minLength={2} maxLength={300} autoComplete="address-level3" value={address.area} onChange={(event) => updateAddress(index, "area", event.target.value)} placeholder="Area, colony or hostel name" />
                        </label>
                      </div>
                      <p className="portal-muted">Delivery city is Indore by default; no city or PIN code needed.</p>
                      {profile.addresses.length > 1 && <button type="button" onClick={() => removeAddress(index)}>Remove address</button>}
                    </fieldset>
                  ))}
                </section>
                <button type="submit" disabled={busy}>{busy ? "Saving…" : "Save profile"}</button>
              </form>
            </section>
          )}
        </>
      )}
      {message && <p role="status" className="portal-muted">{message}</p>}
    </main>
  );
}
