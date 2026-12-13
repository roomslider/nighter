"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCart } from "./app-providers";
import styles from "./app-navigation.module.css";

function isHiddenRoute(pathname) {
  return pathname === "/login" ||
    pathname === "/location-setup" ||
    ["/admin", "/kitchen", "/rider", "/staff", "/staff-app"].some((route) =>
      pathname === route || pathname.startsWith(`${route}/`)
    );
}

export default function AppNavigation() {
  const pathname = usePathname();
  const { cart } = useCart();
  const itemCount = Object.values(cart).reduce((total, item) => total + item.quantity, 0);

  if (isHiddenRoute(pathname)) return null;

  const cartActive = pathname === "/cart" || pathname.startsWith("/checkout");
  const ordersActive = ["/account", "/current-order"].some((route) =>
    pathname === route || pathname.startsWith(`${route}/`)
  );

  return (
    <nav className={`${styles.navigation} customerTheme`} aria-label="Main navigation">
      <Link
        className={styles.navigationItem}
        href="/"
        aria-label="Home"
        aria-current={pathname === "/" ? "page" : undefined}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z" /></svg>
        <span>Home</span>
      </Link>
      <Link
        className={styles.navigationItem}
        href="/account"
        aria-label="Orders"
        aria-current={ordersActive ? "page" : undefined}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14v16H5z" /><path d="M8 8h8M8 12h8M8 16h5" /></svg>
        <span>Orders</span>
      </Link>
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
        aria-current={pathname === "/profile" ? "page" : undefined}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
        <span>Profile</span>
      </Link>
    </nav>
  );
}
