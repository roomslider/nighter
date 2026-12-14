"use client";

import { useEffect, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";

export default function CustomerActivityTracker() {
  const [session, setSession] = useState(null);

  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) return undefined;

    const supabase = createBrowserClient(url, key);
    let active = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) throw error;
      if (active) setSession(data.session);
    }).catch((error) => {
      console.error("Could not load the customer activity session:", error);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!session) return undefined;
    const role = session.user.app_metadata?.role;
    if (role && role !== "customer") return undefined;

    let active = true;
    let failureLogged = false;
    const recordActivity = async () => {
      if (!active || document.visibilityState !== "visible") return;
      try {
        const response = await fetch("/api/customer/activity", {
          method: "POST",
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store",
          keepalive: true
        });
        if (!response.ok) throw new Error(`Activity update failed with status ${response.status}.`);
        failureLogged = false;
      } catch (error) {
        if (!failureLogged) console.error("Could not update customer activity:", error);
        failureLogged = true;
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void recordActivity();
    };

    void recordActivity();
    const interval = window.setInterval(recordActivity, 30_000);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [session]);

  return null;
}
