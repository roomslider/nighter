"use client";

import { useEffect, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";
import { useRouter } from "next/navigation";
import { landingPathForSession } from "../../lib/role-routing.js";
import PhoneOtpLogin from "../auth/phone-otp-login";

function getReturnPath() {
  const requested = new URLSearchParams(window.location.search).get("next");
  if (requested === "/cart?checkout=1") return requested;
  return ["/", "/cart", "/checkout", "/account", "/current-order", "/profile"].includes(requested)
    ? requested
    : "/account";
}

export default function LoginPanel() {
  const router = useRouter();
  const [supabase, setSupabase] = useState(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const next = getReturnPath();
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) {
      setMessage("Customer sign-in is not configured yet.");
      return undefined;
    }

    const client = createBrowserClient(url, key);
    setSupabase(client);
    const { data: listener } = client.auth.onAuthStateChange((_event, session) => {
      if (session) router.replace(landingPathForSession(session, next));
    });
    client.auth.getSession().then(({ data, error }) => {
      if (error) setMessage("Could not check your sign-in session.");
      else if (data.session) router.replace(landingPathForSession(data.session, next));
    }).catch(() => setMessage("Could not check your sign-in session."));
    return () => listener.subscription.unsubscribe();
  }, [router]);

  return (
    <main className="portal loginPage customerTheme">
      <section className="portal-card loginCard">
        <div className="loginBrand">
          <img src="/Gemini_Generated_Image_ro5v2rro5v2rro5v.jpeg" alt="" />
          <span className="loginEyebrow">WELCOME TO NIGHTERS</span>
        </div>
        <h1>Continue with your phone</h1>
        <p>Verify your mobile number with an SMS code to place an order and view your order history.</p>
        <PhoneOtpLogin supabase={supabase} onMessage={setMessage} />
        {message && <p role="status" className="portal-muted">{message}</p>}
      </section>
    </main>
  );
}
