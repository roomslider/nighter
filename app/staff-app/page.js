"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";
import { dashboardPathForRole } from "../../lib/role-routing.js";
import styles from "./staff-app.module.css";

const roles = [
  { title: "Customer", description: "Order food and follow your delivery.", href: "/login?next=%2Faccount" },
  { title: "Kitchen", description: "Manage incoming orders and preparation.", href: "/kitchen" },
  { title: "Rider", description: "Manage delivery offers and your shift.", href: "/rider" },
  { title: "Admin", description: "Manage Nighters operations.", href: "/admin" }
];

export default function StaffAppPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) {
      setMessage("Sign-in is not configured right now.");
      setReady(true);
      return undefined;
    }

    const client = createBrowserClient(url, key);
    const routeSession = (session) => {
      if (!session) {
        setReady(true);
        return;
      }
      router.replace(dashboardPathForRole(session.user.app_metadata?.role) || "/account");
    };
    const { data: listener } = client.auth.onAuthStateChange((_event, session) => routeSession(session));
    client.auth.getSession().then(({ data, error }) => {
      if (error) setMessage("Could not check your sign-in session.");
      routeSession(data.session);
    }).catch(() => {
      setMessage("Could not check your sign-in session.");
      setReady(true);
    });

    return () => listener.subscription.unsubscribe();
  }, [router]);

  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <img className={styles.logo} src="/Gemini_Generated_Image_ro5v2rro5v2rro5v.jpeg" alt="Nighters logo" />
        <p className={styles.eyebrow}>NIGHTERS</p>
        <h1>One app, your Nighters account</h1>
        <p className={styles.intro}>Choose your account type. Your sign-in role decides which area opens.</p>
        {message && <p className={styles.message} role="status">{message}</p>}
        {!ready ? (
          <p className={styles.message} role="status">Checking your account…</p>
        ) : (
          <nav className={styles.roles} aria-label="Choose your Nighters account">
            {roles.map((role) => (
              <Link className={styles.role} href={role.href} key={role.title}>
                <span className={styles.roleTitle}>{role.title}</span>
                <span className={styles.roleDescription}>{role.description}</span>
              </Link>
            ))}
          </nav>
        )}
      </section>
    </main>
  );
}
