"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useCart } from "./app-providers";
import styles from "./app-navigation.module.css";

function isHiddenRoute(pathname) {
  return ["/admin", "/kitchen", "/rider", "/staff"].some((route) =>
    pathname === route || pathname.startsWith(`${route}/`)
  );
}

export default function AppNavigation() {
  const pathname = usePathname();
  const router = useRouter();
  const pendingSearchFocus = useRef(false);
  const { cart } = useCart();
  const itemCount = Object.values(cart).reduce((total, item) => total + item.quantity, 0);

  useEffect(() => {
    if (pathname !== "/" || !pendingSearchFocus.current) return undefined;
    pendingSearchFocus.current = false;
    const frame = window.requestAnimationFrame(() => {
      window.dispatchEvent(new Event("nighters:focus-menu-search"));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pathname]);

  if (isHiddenRoute(pathname)) return null;

  const cartActive = pathname === "/cart" || pathname.startsWith("/checkout");
  const profileActive = ["/profile", "/account", "/current-order"].some((route) =>
    pathname === route || pathname.startsWith(`${route}/`)
  );

  function focusMenuSearch() {
    if (pathname === "/") {
      window.dispatchEvent(new Event("nighters:focus-menu-search"));
      return;
    }
    pendingSearchFocus.current = true;
    router.push("/");
  }

  return (
    <nav className={styles.navigation} aria-label="Main navigation">
      <Link
        className={styles.navigationItem}
        href="/"
        aria-label="Home"
        aria-current={pathname === "/" ? "page" : undefined}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z" /></svg>
        <span>Home</span>
      </Link>
      <button
        className={styles.navigationItem}
        type="button"
        onClick={focusMenuSearch}
        aria-label="Search menu"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></svg>
        <span>Search</span>
      </button>
      <Link
        className={styles.navigationItem}
        href="/cart"
        aria-label={`Cart, ${itemCount} items`}
        aria-current={cartActive ? "page" : undefined}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2l2.2 11.2a2 2 0 0 0 2 1.6h8.5a2 2 0 0 0 1.9-1.4L22 8H6" /><circle cx="10" cy="20" r="1" /><circle cx="18" cy="20" r="1" /></svg>
        {itemCount > 0 && <span className={styles.badge}>{itemCount}</span>}
        <span>Cart</span>
      </Link>
      <Link
        className={styles.navigationItem}
        href="/profile"
        aria-label="Profile"
        aria-current={profileActive ? "page" : undefined}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
        <span>Profile</span>
      </Link>
    </nav>
  );
}
