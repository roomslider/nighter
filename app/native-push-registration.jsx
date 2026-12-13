"use client";

import { useEffect, useRef, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import styles from "./native-push-registration.module.css";

async function saveToken(session, token, method = "POST") {
  const response = await fetch("/api/app/fcm-token", {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.access_token}`
    },
    body: JSON.stringify({ token }),
    cache: "no-store"
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Could not update push registration.");
}

export default function NativePushRegistration() {
  const [session, setSession] = useState(null);
  const [message, setMessage] = useState("");
  const sessionRef = useRef(null);
  const tokenRef = useRef("");

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined;
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) {
      setMessage("Push sign-in is not configured.");
      return undefined;
    }

    const client = createBrowserClient(url, key);
    client.auth.getSession().then(({ data, error }) => {
      if (error) throw error;
      sessionRef.current = data.session;
      setSession(data.session);
    }).catch((error) => {
      console.error("Could not load the native push session.", error);
      setMessage("Could not prepare notifications. Sign in again to retry.");
    });
    const { data: listener } = client.auth.onAuthStateChange((event, nextSession) => {
      if (event === "SIGNED_OUT" && sessionRef.current && tokenRef.current) {
        void saveToken(sessionRef.current, tokenRef.current, "DELETE")
          .catch((error) => console.error("Could not unlink the signed-out push token.", error));
        tokenRef.current = "";
      }
      sessionRef.current = nextSession;
      setSession(nextSession);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !session) return undefined;
    const role = session.user.app_metadata?.role || "customer";
    if (role === "kitchen" || role === "rider") return undefined;

    let active = true;
    let registrationListener;
    let errorListener;
    async function register() {
      try {
        registrationListener = await PushNotifications.addListener("registration", async ({ value }) => {
          if (!active) return;
          try {
            await saveToken(session, value);
            tokenRef.current = value;
            setMessage("");
          } catch (error) {
            console.error("Could not save the native push token.", error);
            setMessage("Notifications could not be connected to this account.");
          }
        });
        errorListener = await PushNotifications.addListener("registrationError", (error) => {
          if (!active) return;
          console.error("Native push registration failed.", error);
          setMessage("Notifications could not be enabled on this device.");
        });
        const permission = await PushNotifications.requestPermissions();
        if (permission.receive !== "granted") {
          if (active) setMessage("Allow notifications in Android settings to receive Nighters updates.");
          return;
        }
        await PushNotifications.register();
      } catch (error) {
        if (!active) return;
        console.error("Could not enable native notifications.", error);
        const pluginMissing = /PushNotifications plugin is not implemented/i.test(error.message || "");
        setMessage(pluginMissing
          ? "This app version needs an update before native notifications can work."
          : error.message || "Could not enable notifications.");
      }
    }
    void register();
    return () => {
      active = false;
      if (registrationListener) void registrationListener.remove();
      if (errorListener) void errorListener.remove();
    };
  }, [session]);

  if (!message) return null;
  return <p className={styles.status} role="status">{message}</p>;
}
