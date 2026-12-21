"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
const EMPTY_ADDRESS = { type: "home", label: "Home", flatRoom: "", area: "", landmark: "", isDefault: true };
const EMPTY_PROFILE = { username: "", referralCode: "", profileCompleted: false, fullName: "", phone: "", age: "", addresses: [EMPTY_ADDRESS] };

export default function ProfilePanel() {
  const router = useRouter();
  const [supabase, setSupabase] = useState(null);
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState(EMPTY_PROFILE);
  const [savedProfile, setSavedProfile] = useState(null);
  const [editingProfile, setEditingProfile] = useState(true);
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
        const addresses = body.profile?.addresses?.length
          ? body.profile.addresses.map((address) => ({
            ...address,
            flatRoom: address.flatRoom || "",
            area: address.area || address.address || "",
            landmark: address.landmark || ""
          }))
          : [{ ...EMPTY_ADDRESS }];
        const defaultIndex = addresses.findIndex((address) => address.isDefault);
        const nextProfile = {
          username: body.profile?.username || "",
          referralCode: "",
          profileCompleted: Boolean(body.profile?.profile_completed_at),
          fullName: body.profile?.full_name || body.account.name || "",
          phone: body.profile?.phone || body.account.phone || "",
          age: body.profile?.age ?? "",
          addresses: addresses.map((address, index) => ({
            ...address,
            isDefault: index === (defaultIndex < 0 ? 0 : defaultIndex)
          }))
        };
        setProfile(nextProfile);
        setSavedProfile(nextProfile);
        setEditingProfile(!Boolean(body.profile?.profile_completed_at));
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
    else router.replace("/");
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
      const nextProfile = {
        username: body.profile.username,
        referralCode: "",
        profileCompleted: Boolean(body.profile.profile_completed_at),
        fullName: body.profile.full_name,
        phone: body.profile.phone,
        age: body.profile.age ?? "",
        addresses: body.profile.addresses.map((address, index) => ({
          ...address,
          isDefault: address.isDefault === true || index === 0
        }))
      };
      setProfile(nextProfile);
      setSavedProfile(nextProfile);
      setEditingProfile(false);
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
      : {
        ...current,
        addresses: [...current.addresses, { ...EMPTY_ADDRESS, isDefault: false }]
      });
  }

  function removeAddress(index) {
    setProfile((current) => {
      if (current.addresses.length <= 1) return current;
      const addresses = current.addresses.filter((_, addressIndex) => addressIndex !== index);
      if (!addresses.some((address) => address.isDefault)) {
        addresses[0] = { ...addresses[0], isDefault: true };
      }
      return { ...current, addresses };
    });
  }

  function setDefaultAddress(index) {
    setProfile((current) => ({
      ...current,
      addresses: current.addresses.map((address, addressIndex) => ({
        ...address,
        isDefault: addressIndex === index
      }))
    }));
  }

  function cancelProfileEdit() {
    if (!savedProfile) return;
    setProfile(savedProfile);
    setEditingProfile(false);
  }

  return (
    <main className={`portal customerTheme ${styles.profilePage}`}>
      <Link className={styles.backLink} href="/">← Back to Nighters</Link>
      <header className={styles.hero}>
        <span className={styles.kicker}>YOUR ACCOUNT</span>
        <h1>Profile &amp; saved places</h1>
        <p>Keep your details and delivery addresses ready for your next order.</p>
      </header>
      {!authReady ? (
        <p className="portal-muted" role="status">Checking your account…</p>
      ) : !session ? (
        <section className={`portal-card ${styles.profileCard}`}>
          <p>Sign in to view and edit your profile.</p>
          <Link className="googleLogin" href="/login?next=%2Fprofile">Continue to sign in</Link>
        </section>
      ) : (
        <>
          <div className={`portal-row ${styles.accountBar}`}>
            <span>{profile.username ? `@${profile.username}` : "Signed in"}</span>
          </div>
          <nav className={styles.orderLinks} aria-label="Order pages">
            <Link href="/current-order">Current order</Link>
            <Link href="/account">Order history</Link>
            <Link href="/wallet">Wallet</Link>
          </nav>
          {!profileReady ? (
            <p className="portal-muted" role="status">Loading your profile…</p>
          ) : (
            <section className={`portal-card ${styles.profileCard}`}>
              {editingProfile ? (
                <form className={`portal-form ${styles.profileForm}`} onSubmit={saveProfile}>
                <div className={styles.profileFields}>
                  <label className={styles.profileField}>
                    Full name
                    <input required autoComplete="name" minLength={2} maxLength={80} value={profile.fullName} onChange={(event) => setProfile({ ...profile, fullName: event.target.value })} />
                  </label>
                  <label className={styles.profileField}>
                    Mobile number
                    <input required type="tel" inputMode="tel" autoComplete="tel" value={profile.phone} onChange={(event) => setProfile({ ...profile, phone: event.target.value })} />
                  </label>
                  <label className={styles.profileField}>
                    Username
                    <input required autoComplete="username" autoCapitalize="none" spellCheck="false" minLength={3} maxLength={24} pattern="[a-zA-Z0-9_]{3,24}" readOnly={profile.profileCompleted} value={profile.username} onChange={(event) => setProfile({ ...profile, username: event.target.value.toLowerCase() })} />
                  </label>
                  <label className={styles.profileField}>
                    Age (optional)
                    <input type="number" min="13" max="120" value={profile.age} onChange={(event) => setProfile({ ...profile, age: event.target.value })} />
                  </label>
                </div>
                <p className={styles.usernameHint}>Usernames are unique and permanent; use 3–24 letters, numbers or underscores.</p>
                {!profile.profileCompleted && (
                  <label className={styles.profileField}>
                    Referral code (optional)
                    <input
                      autoCapitalize="characters"
                      autoComplete="off"
                      maxLength={40}
                      pattern="[a-zA-Z0-9]{3,40}"
                      value={profile.referralCode}
                      onChange={(event) => setProfile({ ...profile, referralCode: event.target.value.toUpperCase() })}
                    />
                    <span className={styles.usernameHint}>Enter a friend's code during your first profile setup; both of you receive the same promotional wallet credit.</span>
                  </label>
                )}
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
                          Flat / house / room number
                          <input required minLength={1} maxLength={120} value={address.flatRoom} onChange={(event) => updateAddress(index, "flatRoom", event.target.value)} placeholder="Flat 12, Room 4" />
                        </label>
                        <label>
                          Area / colony / hostel
                          <input required minLength={2} maxLength={300} autoComplete="address-level3" value={address.area} onChange={(event) => updateAddress(index, "area", event.target.value)} placeholder="Area, colony or hostel name" />
                        </label>
                      </div>
                      <p className="portal-muted">Delivery city is Indore by default; no city or PIN code needed.</p>
                      <label className={styles.defaultAddress}>
                        <input
                          type="radio"
                          name="default-delivery-address"
                          checked={Boolean(address.isDefault)}
                          onChange={() => setDefaultAddress(index)}
                        />
                        <span>Use as default delivery address</span>
                      </label>
                      {profile.addresses.length > 1 && <button type="button" onClick={() => removeAddress(index)}>Remove address</button>}
                    </fieldset>
                  ))}
                </section>
                <div className={styles.profileFormActions}>
                  <button className={styles.saveButton} type="submit" disabled={busy}>
                    {busy ? "Saving…" : "Save profile"}
                  </button>
                  {savedProfile && (
                    <button className={styles.cancelEdit} type="button" onClick={cancelProfileEdit} disabled={busy}>
                      Cancel
                    </button>
                  )}
                </div>
              </form>
              ) : (
                <section className={styles.profileSummary} aria-labelledby="profile-summary-title">
                  <div className={styles.summaryHeader}>
                    <div>
                      <span className={styles.kicker}>SAVED PROFILE</span>
                      <h2 id="profile-summary-title">{profile.fullName || "Your profile"}</h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setProfile(savedProfile || profile);
                        setEditingProfile(true);
                      }}
                    >
                      Edit
                    </button>
                  </div>
                  <dl className={styles.summaryFields}>
                    <div><dt>Mobile</dt><dd>{profile.phone || "Not added"}</dd></div>
                    <div><dt>Username</dt><dd>{profile.username ? `@${profile.username}` : "Not added"}</dd></div>
                    {profile.age && <div><dt>Age</dt><dd>{profile.age}</dd></div>}
                  </dl>
                  <div className={styles.summaryAddresses}>
                    <h3>Saved addresses</h3>
                    {profile.addresses.map((address, index) => (
                      <div className={styles.savedAddressPreview} key={`${address.type}-${address.flatRoom}-${index}`}>
                        <strong>{address.label || address.type || `Address ${index + 1}`}{address.isDefault ? " · Default" : ""}</strong>
                        <span>{[address.flatRoom, address.floor, address.area, address.landmark].filter(Boolean).join(", ") || "Address details not added"}</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </section>
          )}
        </>
      )}
      <section className={styles.profileExtras} aria-label="About, frequently asked questions, feedback and support">
        <details className={styles.infoAccordion}>
          <summary>About Nighters &amp; services</summary>
          <div className={styles.infoContent}>
            <p>Nighters serves late-night food, cakes and treats in Indore, with delivery available in serviceable areas.</p>
            <p>Browse the menu, save delivery addresses, follow current orders and review delivered orders from your account.</p>
            <Link href="/delivery">Read delivery details</Link>
          </div>
        </details>
        <details className={styles.infoAccordion}>
          <summary>Frequently asked questions</summary>
          <div className={styles.faqList}>
            <details>
              <summary>Where do you deliver?</summary>
              <p>We deliver in serviceable areas of Indore. Your location is checked during checkout.</p>
            </details>
            <details>
              <summary>What is the delivery fee?</summary>
              <p>Delivery is ₹29 when the items subtotal is below ₹199, and free at ₹199 or above.</p>
            </details>
            <details>
              <summary>How can I track my order?</summary>
              <p>Open Current order from your profile to see order status, delivery tracking and chat options.</p>
            </details>
            <details>
              <summary>How do I share feedback?</summary>
              <p>Review a delivered order from Order history, or email us from the Feedback section below.</p>
            </details>
          </div>
        </details>
        <details className={styles.infoAccordion}>
          <summary>Feedback</summary>
          <div className={styles.infoContent}>
            <p>Tell us what went well or what we can improve.</p>
            <a href="mailto:hariomchoudhary0007@gmail.com?subject=Nighters%20feedback">Email your feedback</a>
            <Link href="/account">Review a delivered order</Link>
          </div>
        </details>
        <details className={styles.infoAccordion}>
          <summary>Help &amp; support</summary>
          <div className={styles.infoContent}>
            <p>For order, payment or delivery help, include your order number when you contact us.</p>
            <Link href="/contact">Contact support</Link>
            <a href="tel:+919131181848">Call 9131181848</a>
            <a href="mailto:hariomchoudhary0007@gmail.com">Email support</a>
          </div>
        </details>
      </section>
      {message && <p role="status" className={`portal-muted ${styles.profileMessage}`}>{message}</p>}
      {session && (
        <div className={styles.signOutArea}>
          <button className={styles.signOutButton} type="button" onClick={signOut}>Sign out</button>
        </div>
      )}
    </main>
  );
}
