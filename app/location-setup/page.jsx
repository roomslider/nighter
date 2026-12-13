"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";
import styles from "./location-setup.module.css";

function saveLocalDeliveryLocation(address) {
  try {
    localStorage.setItem("nighters-welcome-seen", "yes");
    localStorage.removeItem("nighters-location-enabled");
    localStorage.setItem("nighters-user-location", JSON.stringify({
      latitude: address.latitude,
      longitude: address.longitude
    }));
    localStorage.setItem("nighters-delivery-area", JSON.stringify({
      primary: address.area,
      secondary: address.house || address.flatRoom,
      hasHouseNumber: true
    }));
  } catch (error) {
    console.warn("Could not cache the delivery location.", error);
  }
}

function locationErrorMessage(error) {
  if (error.code === 1) {
    return "Location is blocked. Allow it in this site's browser settings, then tap Enable location again.";
  }
  if (error.code === 2) {
    return "Device location is unavailable. Turn on location services and try again.";
  }
  if (error.code === 3) {
    return "The location request timed out. Please try again.";
  }
  return "Could not get your location. Please try again.";
}

export default function LocationSetupPage() {
  const router = useRouter();
  const requestStarted = useRef(false);
  const [accessToken, setAccessToken] = useState("");
  const [coordinates, setCoordinates] = useState(null);
  const [house, setHouse] = useState("");
  const [area, setArea] = useState("");
  const [loading, setLoading] = useState(true);
  const [requestingLocation, setRequestingLocation] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  const requestLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setMessage("This browser does not support location. Use a browser with location access enabled.");
      setLoading(false);
      return;
    }

    setRequestingLocation(true);
    setMessage("");
    navigator.geolocation.getCurrentPosition((position) => {
      setCoordinates({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude
      });
      setRequestingLocation(false);
      setLoading(false);
    }, (error) => {
      console.error("Could not get the delivery location.", error);
      setMessage(locationErrorMessage(error));
      setRequestingLocation(false);
      setLoading(false);
    }, {
      enableHighAccuracy: true,
      timeout: 20000,
      maximumAge: 0
    });
  }, []);

  useEffect(() => {
    let active = true;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) {
      setMessage("Customer sign-in is not configured.");
      setLoading(false);
      return undefined;
    }

    const client = createBrowserClient(url, key);
    client.auth.getSession().then(async ({ data, error }) => {
      if (!active) return;
      if (error) throw error;
      if (!data.session) {
        router.replace("/login");
        return;
      }

      setAccessToken(data.session.access_token);
      const response = await fetch("/api/profile/location", {
        headers: { Authorization: `Bearer ${data.session.access_token}` },
        cache: "no-store"
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not check your saved location.");
      if (!active) return;
      if (result.address) {
        saveLocalDeliveryLocation(result.address);
        router.replace("/");
        return;
      }

      setLoading(false);
      if (!requestStarted.current) {
        requestStarted.current = true;
        requestLocation();
      }
    }).catch((error) => {
      if (!active) return;
      console.error("Could not prepare delivery location setup.", error);
      setMessage(error.message || "Could not prepare location setup. Please try again.");
      setLoading(false);
    });

    return () => { active = false; };
  }, [requestLocation, router]);

  async function saveLocation(event) {
    event.preventDefault();
    if (!accessToken || !coordinates || saving) return;
    setSaving(true);
    setMessage("");
    try {
      const response = await fetch("/api/profile/location", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({ ...coordinates, house, area }),
        cache: "no-store"
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save your delivery location.");
      saveLocalDeliveryLocation(result.address);
      router.replace("/");
    } catch (error) {
      console.error("Could not save the delivery location.", error);
      setMessage(error.message || "Could not save your delivery location.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className={`portal customerTheme ${styles.locationPage}`}>
      <section className={`portal-card ${styles.locationCard}`}>
        <div className={styles.brand}>
          <img src="/Gemini_Generated_Image_ro5v2rro5v2rro5v.jpeg" alt="" />
          <span>WELCOME TO NIGHTERS</span>
        </div>
        <h1>Set your delivery location</h1>
        <p className={styles.intro}>We need your GPS location to deliver your order. Add your flat or house number and colony to continue.</p>

        {loading || requestingLocation ? (
          <p className={styles.status} role="status">
            {requestingLocation ? "Waiting for location permission…" : "Preparing location setup…"}
          </p>
        ) : coordinates ? (
          <form className={styles.form} onSubmit={saveLocation}>
            <p className={styles.success} role="status">GPS location captured.</p>
            <label>
              Flat or house number
              <input
                autoComplete="address-line1"
                maxLength={120}
                required
                value={house}
                onChange={(event) => setHouse(event.target.value)}
              />
            </label>
            <label>
              Colony or area
              <input
                autoComplete="address-level3"
                maxLength={300}
                required
                value={area}
                onChange={(event) => setArea(event.target.value)}
              />
            </label>
            {message && <p className={styles.error} role="alert">{message}</p>}
            <button type="submit" disabled={saving}>
              {saving ? "Saving location…" : "Save and open menu"}
            </button>
          </form>
        ) : (
          <div className={styles.locationPrompt}>
            {message && <p className={styles.error} role="alert">{message}</p>}
            <button type="button" disabled={requestingLocation} onClick={requestLocation}>
              {requestingLocation ? "Requesting location…" : "Enable location"}
            </button>
          </div>
        )}
      </section>
    </main>
  );
}
