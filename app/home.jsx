"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "./home.module.css";
import { useCart, useMenu, useMenuItemUpdater } from "./app-providers";
import { createBrowserClient } from "@supabase/ssr";
import { dashboardPathForRole } from "../lib/role-routing.js";
import { uploadMenuImage } from "../lib/cloudinary-upload.js";
import { deliveryFeeForSubtotal, FREE_DELIVERY_THRESHOLD_INR } from "../lib/order-pricing.js";
import GoogleLogin from "./auth/google-login";
import GoogleOneTap from "./auth/google-one-tap";

const HERO_LINES = [
  "Raat lambi, cravings stronger.",
  "Bas ek snack... pakka? 👀",
  "Kal se healthy. Aaj fries.",
  "POV: fridge khaali, cravings full.",
  "Kaam kal bhi hoga. Maggi abhi.",
  "Midnight mood? Samosa samajh gaya."
];
const FOOD_ART = ["🥟", "🍔", "🌯", "🥪", "🍫", "🍜", "🍝", "🍟", "🥟", "🧀", "🍕", "🍫", "🥖", "🥤", "☕", "🍱"];

function itemPrice(item, line) {
  return (item.price || 0) + (line?.cheese ? 19 : 0) + (line?.paneer ? 19 : 0);
}

function itemCategory(item) {
  return item.subcategory || item.category.replace(/ \(.*/, "");
}

export default function NightersHome() {
  const router = useRouter();
  const menu = useMenu();
  const updateMenuItem = useMenuItemUpdater();
  const { cart, cartLoaded, setQuantity } = useCart();
  const [search, setSearch] = useState("");
  const searchInputRef = useRef(null);
  const cartBarRef = useRef(null);
  const deliverySparkleTimerRef = useRef(null);
  const [activeCategory, setActiveCategory] = useState(0);
  const [selectedItem, setSelectedItem] = useState(null);
  const [detailImageError, setDetailImageError] = useState(false);
  const [cartPulse, setCartPulse] = useState(0);
  const [deliverySparkleKey, setDeliverySparkleKey] = useState(0);
  const [showDeliverySparkle, setShowDeliverySparkle] = useState(false);
  const [editingMenuItem, setEditingMenuItem] = useState(null);
  const [editPrice, setEditPrice] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editQuoteOnly, setEditQuoteOnly] = useState(false);
  const [editImageFile, setEditImageFile] = useState(null);
  const [editImagePreview, setEditImagePreview] = useState("");
  const [savingMenuItem, setSavingMenuItem] = useState(false);
  const [menuEditorMessage, setMenuEditorMessage] = useState("");
  const [heroIndex, setHeroIndex] = useState(0);
  const [location, setLocation] = useState({ primary: "Location not set", secondary: "Allow access to show your area" });
  const [locating, setLocating] = useState(false);
  const [showPermissions, setShowPermissions] = useState(false);
  const [supabase, setSupabase] = useState(null);
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [showGoogleLogin, setShowGoogleLogin] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const showGoogleLoginFallback = useCallback(() => {
    try {
      if (localStorage.getItem("nighters-google-login-seen") !== "yes") {
        setShowGoogleLogin(true);
      }
    } catch {
      setShowGoogleLogin(true);
    }
  }, []);

  const lines = Object.values(cart);
  const itemCount = lines.reduce((total, line) => total + line.quantity, 0);
  const subtotal = lines.reduce((total, line) => {
    const item = menu.flatMap((category) => category.items).find((entry) => entry.id === line.id);
    return total + (item ? itemPrice(item, line) * line.quantity : 0);
  }, 0);
  const deliveryFee = deliveryFeeForSubtotal(subtotal);
  const orderTotal = itemCount ? subtotal + deliveryFee : 0;
  const freeDeliveryRemaining = Math.max(0, FREE_DELIVERY_THRESHOLD_INR - subtotal);
  const deliveryProgress = Math.min(100, subtotal / FREE_DELIVERY_THRESHOLD_INR * 100);
  const cartBarEmpty = !cartLoaded || itemCount === 0;
  const selectedArtIndex = selectedItem
    ? Math.max(0, menu.flatMap((category) => category.items).findIndex((item) => item.id === selectedItem.id)) % FOOD_ART.length
    : 0;

  useEffect(() => () => {
    if (deliverySparkleTimerRef.current !== null) window.clearTimeout(deliverySparkleTimerRef.current);
  }, []);
  const filteredMenu = useMemo(() => {
    const query = search.trim().toLowerCase();
    return menu.map((category) => ({
      ...category,
      items: category.items.filter((item) =>
        !query ||
        item.name.toLowerCase().includes(query) ||
        item.subcategory.toLowerCase().includes(query) ||
        category.name.toLowerCase().includes(query)
      )
    }));
  }, [menu, search]);

  const requestLocation = useCallback(async () => {
    if (!navigator.geolocation) {
      setLocation({ primary: "Location unavailable", secondary: "This browser does not support location access." });
      return;
    }

    setLocating(true);
    setLocation({ primary: "Finding your location…", secondary: "Allow access in your browser" });
    let position;
    try {
      position = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: false,
          timeout: 15000,
          maximumAge: 60000
        });
      });
    } catch (error) {
      console.error("Could not get the current location.", error);
      setLocation({
        primary: "Could not get location",
        secondary: error.code === 1
          ? "Allow location access in browser settings."
          : error.code === 3 ? "Location request timed out. Tap to retry." : "Check location services and tap to retry."
      });
      setLocating(false);
      return;
    }
    try {
      localStorage.setItem("nighters-location-enabled", "yes");
      localStorage.setItem("nighters-user-location", JSON.stringify({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude
      }));
    } catch (error) {
      console.warn("Could not save location preferences.", error);
    }

    try {
      const query = new URLSearchParams({
        format: "jsonv2",
        lat: String(position.coords.latitude),
        lon: String(position.coords.longitude),
        zoom: "18",
        addressdetails: "1"
      });
      const response = await fetch(`https://nominatim.openstreetmap.org/reverse?${query}`, {
        headers: { Accept: "application/json" }
      });
      if (!response.ok) throw new Error(`OpenStreetMap lookup returned HTTP ${response.status}`);
      const result = await response.json();
      const address = result.address || {};
      const area = address.neighbourhood || address.suburb || address.quarter ||
        address.city_district || address.residential || address.village ||
        address.town || address.city || address.county || result.name;
      const city = address.city || address.town || address.village || address.municipality || address.county;
      const secondary = [city, address.state]
        .filter((value, index, values) => value && value !== area && values.indexOf(value) === index)
        .join(", ") || result.display_name || "Address found";
      const nextLocation = {
        primary: area || result.display_name?.split(",")[0] || "Address found",
        secondary
      };
      setLocation(nextLocation);
      try {
        localStorage.setItem("nighters-delivery-area", JSON.stringify(nextLocation));
      } catch (error) {
        console.warn("Could not save the delivery area.", error);
      }
    } catch (error) {
      console.error("Could not look up the current address with OpenStreetMap.", error);
      setLocation({ primary: "Address unavailable", secondary: "Could not look up this address. Tap to retry." });
    } finally {
      setLocating(false);
    }
  }, []);

  useEffect(() => {
    try {
      const savedArea = localStorage.getItem("nighters-delivery-area");
      if (savedArea) {
        const parsed = JSON.parse(savedArea);
        if (typeof parsed.primary === "string" && typeof parsed.secondary === "string") setLocation(parsed);
      }
      if (localStorage.getItem("nighters-permissions-setup") !== "yes") {
        setShowPermissions(true);
      } else if (localStorage.getItem("nighters-location-enabled") === "yes") {
        requestLocation();
      }
    } catch (error) {
      console.warn("Could not restore location preferences.", error);
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) {
      setAuthReady(true);
      return;
    }
    const client = createBrowserClient(url, key);
    setSupabase(client);
    client.auth.getSession().then(({ data, error }) => {
      if (error) console.warn("Could not check the saved sign-in session.", error);
      setSession(data.session);
      setAuthReady(true);
      if (!data.session && !process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID) showGoogleLoginFallback();
    }).catch((error) => {
      console.error("Could not check the saved sign-in session.", error);
      setAuthReady(true);
    });
    const { data: listener } = client.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthReady(true);
      if (nextSession) setShowGoogleLogin(false);
    });
    return () => listener.subscription.unsubscribe();
  }, [requestLocation, showGoogleLoginFallback]);

  const role = session?.user?.app_metadata?.role;
  const staffDashboard = role === "kitchen" || role === "rider"
    ? dashboardPathForRole(role)
    : null;
  useEffect(() => {
    if (staffDashboard) router.replace(staffDashboard);
  }, [router, staffDashboard]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
    const timer = window.setInterval(() => setHeroIndex((index) => (index + 1) % HERO_LINES.length), 6000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!selectedItem && !editingMenuItem) return undefined;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") {
        setSelectedItem(null);
        setEditingMenuItem(null);
      }
    };
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [selectedItem, editingMenuItem]);

  useEffect(() => {
    if (!editImageFile || !editingMenuItem) {
      setEditImagePreview("");
      return undefined;
    }
    const preview = URL.createObjectURL(editImageFile);
    setEditImagePreview(preview);
    return () => URL.revokeObjectURL(preview);
  }, [editImageFile, editingMenuItem]);

  useEffect(() => {
    const sections = menu.map((_, index) => document.getElementById(`category-${index}`)).filter(Boolean);
    if (!("IntersectionObserver" in window) || !sections.length) return undefined;
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.find((entry) => entry.isIntersecting);
      if (visible) setActiveCategory(Number(visible.target.dataset.index));
    }, { rootMargin: "-120px 0px -70% 0px" });
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [menu, filteredMenu]);

  function allowPermissions() {
    try {
      localStorage.setItem("nighters-permissions-setup", "yes");
    } catch (error) {
      console.warn("Could not save permission preferences.", error);
    }
    setShowPermissions(false);
    requestLocation();
    if ("Notification" in window && Notification.permission === "default") {
      try {
        Notification.requestPermission().catch((error) => console.error("Could not request notification permission.", error));
      } catch (error) {
        console.error("Could not request notification permission.", error);
      }
    }
  }

  function deferPermissions() {
    try {
      localStorage.setItem("nighters-permissions-setup", "yes");
    } catch (error) {
      console.warn("Could not save permission preferences.", error);
    }
    setShowPermissions(false);
  }

  function closeGoogleLogin() {
    try {
      localStorage.setItem("nighters-google-login-seen", "yes");
    } catch (error) {
      console.warn("Could not save login prompt preference.", error);
    }
    setShowGoogleLogin(false);
  }

  function flyToCart(trigger) {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const origin = trigger?.closest("[data-flight-origin]");
    const source = origin?.querySelector("img[data-flight-image]") ||
      origin?.querySelector("[data-flight-image]");
    const cartBar = cartBarRef.current;
    if (!source || !cartBar) return;

    const sourceRect = source.getBoundingClientRect();
    const cartRect = cartBar.getBoundingClientRect();
    const hiddenOffset = cartBar.dataset.empty === "true" ? cartRect.height + 24 : 0;
    const deltaX = cartRect.left + cartRect.width * 0.82 - (sourceRect.left + sourceRect.width / 2);
    const destinationTop = cartRect.top - hiddenOffset;
    const deltaY = destinationTop + cartRect.height * 0.68 - (sourceRect.top + sourceRect.height / 2);
    const arcHeight = Math.min(110, Math.max(42, Math.hypot(deltaX, deltaY) * 0.14));
    const flyingImage = source.cloneNode(true);
    flyingImage.removeAttribute("data-flight-image");
    flyingImage.className = styles.flyClone;
    flyingImage.setAttribute("aria-hidden", "true");
    Object.assign(flyingImage.style, {
      left: `${sourceRect.left}px`,
      top: `${sourceRect.top}px`,
      width: `${sourceRect.width}px`,
      height: `${sourceRect.height}px`
    });
    flyingImage.style.setProperty("--fly-x", `${deltaX}px`);
    flyingImage.style.setProperty("--fly-y", `${deltaY}px`);
    flyingImage.style.setProperty("--fly-mid-x", `${deltaX * 0.52}px`);
    flyingImage.style.setProperty("--fly-mid-y", `${deltaY * 0.52 - arcHeight}px`);
    document.body.append(flyingImage);
    window.requestAnimationFrame(() => flyingImage.classList.add(styles.flyCloneActive));
    window.setTimeout(() => flyingImage.remove(), 650);
  }

  function addOrChange(item, delta, trigger) {
    const line = cart[item.id];
    setQuantity(item.id, (line?.quantity || 0) + delta);
    if (delta > 0) {
      flyToCart(trigger);
      setCartPulse((pulse) => pulse + 1);
      const addedSubtotal = itemPrice(item, line) * delta;
      if (subtotal < FREE_DELIVERY_THRESHOLD_INR &&
          subtotal + addedSubtotal >= FREE_DELIVERY_THRESHOLD_INR) {
        setDeliverySparkleKey((key) => key + 1);
        setShowDeliverySparkle(true);
        if (deliverySparkleTimerRef.current !== null) window.clearTimeout(deliverySparkleTimerRef.current);
        deliverySparkleTimerRef.current = window.setTimeout(() => setShowDeliverySparkle(false), 900);
      }
    }
  }

  function focusMenuSearch() {
    searchInputRef.current?.focus();
  }

  function openItemDetails(item) {
    setDetailImageError(false);
    setSelectedItem(item);
  }

  function openMenuEditor(item) {
    setEditingMenuItem(item);
    setEditPrice(item.price === null ? "" : String(item.price));
    setEditDescription(item.description || "");
    setEditQuoteOnly(item.quoteOnly);
    setEditImageFile(null);
    setMenuEditorMessage("");
  }

  async function saveMenuItemEdit(event) {
    event.preventDefault();
    if (!editingMenuItem || !session?.access_token) return;

    const priceInr = Number(editPrice);
    if (!editQuoteOnly && (!Number.isInteger(priceInr) || priceInr < 0)) {
      setMenuEditorMessage("Enter a non-negative whole-number price.");
      return;
    }

    setSavingMenuItem(true);
    setMenuEditorMessage("");
    try {
      const imageUrl = editImageFile
        ? await uploadMenuImage(editImageFile, session.access_token)
        : undefined;
      const response = await fetch("/api/admin/menu", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`
        },
        body: JSON.stringify({
          id: editingMenuItem.id,
          description: editDescription,
          quoteOnly: editQuoteOnly,
          ...(editQuoteOnly ? {} : { priceInr }),
          ...(imageUrl ? { imageUrl } : {})
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save this menu item.");
      updateMenuItem({
        id: result.item.id,
        description: result.item.description,
        price: result.item.price_inr,
        quoteOnly: result.item.quote_only,
        imageUrl: result.item.image_url || ""
      });
      setMenuEditorMessage(`${editingMenuItem.name} updated.`);
      setEditingMenuItem(null);
    } catch (error) {
      setMenuEditorMessage(error.message);
    } finally {
      setSavingMenuItem(false);
    }
  }

  if (!authReady || staffDashboard) {
    return <main className={styles.home} aria-busy="true" />;
  }

  async function enquire(item) {
    setDetailImageError(false);
    const message = `Hi Nighters, I'd like to enquire about ${item.name} (${item.subcategory}). Please share the price and customisation options.`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Nighters cake enquiry", text: message });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(message);
        setSelectedItem({ ...item, enquiryMessage: "Enquiry copied. Share it with Nighters to ask about pricing and customisation." });
      } else {
        setSelectedItem({ ...item, enquiryMessage: message });
      }
    } catch (error) {
      if (error.name !== "AbortError") {
        console.error("Could not share the cake enquiry.", error);
        setSelectedItem({ ...item, enquiryMessage: "Could not open sharing. Please try again." });
      }
    }
  }

  return (
    <div className={styles.home}>
      <GoogleOneTap
        supabase={supabase}
        enabled={authReady && !session && !showPermissions}
        onMessage={setAuthMessage}
        onUnavailable={showGoogleLoginFallback}
      />
      <header className={styles.header}>
        <div className={styles.brandRow}>
          <Link className={styles.brand} href="/" aria-label="Nighters home">
            <img src="/Gemini_Generated_Image_ro5v2rro5v2rro5v.jpeg" alt="" />
            <span>Nighters</span>
          </Link>
          <p>Late night cravings<br />Powered by Nighters</p>
        </div>
        <button
          className={styles.profileButton}
          type="button"
          aria-label="Open account menu"
          aria-expanded={accountMenuOpen}
          aria-controls="account-menu"
          onClick={() => setAccountMenuOpen((open) => !open)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 6h16M4 12h16M4 18h16" />
          </svg>
        </button>
        {accountMenuOpen && (
          <nav className={styles.profileMenu} id="account-menu" aria-label="Account menu">
            <Link href="/profile" onClick={() => setAccountMenuOpen(false)}>Profile</Link>
            <Link href="/account" onClick={() => setAccountMenuOpen(false)}>Order history</Link>
            <Link href="/current-order" onClick={() => setAccountMenuOpen(false)}>Current order</Link>
            <Link href="/cart" onClick={() => setAccountMenuOpen(false)}>Cart</Link>
          </nav>
        )}
        <button className={styles.location} type="button" onClick={requestLocation} disabled={locating}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>
          <span><small>Deliver to</small><strong>{location.primary}</strong><small>{location.secondary}</small></span>
          <span className={styles.chevron} aria-hidden="true">⌄</span>
        </button>
      </header>
      <section className={styles.hero} aria-label="Late-night vibes">
        <span className={styles.kicker}>NIGHT SHIFT MOOD</span>
        <p className={styles.heroLine} aria-live="polite">{HERO_LINES[heroIndex]}</p>
        <p className={styles.heroSub}>Good food. Zero judgement.</p>
        <div className={styles.heroDots} aria-hidden="true">
          {HERO_LINES.map((line, index) => <i className={index === heroIndex ? styles.activeDot : ""} key={line} />)}
        </div>
      </section>

      <div className={styles.toolbar}>
        <input ref={searchInputRef} type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search menu…" aria-label="Search menu" />
        <nav className={styles.tabs} aria-label="Menu categories">
          {menu.map((category, index) => (
            <button
              className={index === activeCategory ? styles.activeTab : ""}
              key={category.name}
              type="button"
              onClick={() => {
                setActiveCategory(index);
                document.getElementById(`category-${index}`)?.scrollIntoView({ behavior: "smooth" });
              }}
            >
              {category.name.replace(/ \(.*/, "")}
            </button>
          ))}
        </nav>
      </div>

      <main className={styles.menu} id="menu">
        {filteredMenu.map((category, index) => {
          if (!category.items.length) return null;
          const isCakeCategory = category.name === "Cakes";
          const groups = [...new Set(category.items.map((item) => item.subcategory || ""))];
          return (
            <section id={`category-${index}`} data-index={index} className={styles.category} key={category.name}>
              <h2>{category.name}{category.hasAddons && <small>Add-ons: Cheese ₹19 · Paneer ₹19</small>}</h2>
              {isCakeCategory ? groups.map((group) => (
                <div key={group || "other"}>
                  <h3 className={styles.subheading}>{group}</h3>
                  <div className={styles.foodRow}>
                    {category.items.filter((item) => (item.subcategory || "") === group).map((item) => (
                      <ProductCard
                        key={item.id}
                        item={item}
                        artIndex={index}
                        isAdmin={role === "admin"}
                        line={cart[item.id]}
                        onDetail={() => openItemDetails(item)}
                        onEdit={() => openMenuEditor(item)}
                        onChange={(delta, trigger) => addOrChange(item, delta, trigger)}
                        onEnquire={() => enquire(item)}
                      />
                    ))}
                  </div>
                </div>
              )) : (
                <div className={styles.foodRow}>
                  {category.items.map((item) => (
                    <ProductCard
                      key={item.id}
                      item={item}
                      artIndex={index}
                      isAdmin={role === "admin"}
                      line={cart[item.id]}
                      onDetail={() => openItemDetails(item)}
                      onEdit={() => openMenuEditor(item)}
                      onChange={(delta, trigger) => addOrChange(item, delta, trigger)}
                      onEnquire={() => enquire(item)}
                    />
                  ))}
                </div>
              )}
            </section>
          );
        })}
        {!filteredMenu.some((category) => category.items.length) && <p className={styles.noResults}>No items found.</p>}
      </main>
      {menuEditorMessage && !editingMenuItem && <p className={styles.menuEditorStatus} role="status">{menuEditorMessage}</p>}

      <footer className={styles.attribution}>
        <div className={styles.footerContent}>
          <section className={styles.footerBrand}>
            <Link href="/" className={styles.footerLogo}>Nighters</Link>
            <p>Late-night food, cakes, and treats in Indore, delivered by Nighters riders.</p>
          </section>
          <section className={styles.footerSupport}>
            <strong>Customer support</strong>
            <a href="tel:+919131181848">9131181848</a>
            <a href="mailto:hariomchoudhary0007@gmail.com">hariomchoudhary0007@gmail.com</a>
            <span>Indore, Madhya Pradesh</span>
          </section>
          <nav className={styles.policyLinks} aria-label="Policies and support">
            <strong>Policies</strong>
            <Link href="/terms">Terms</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/refunds">Refunds</Link>
            <Link href="/delivery">Delivery</Link>
            <Link href="/contact">Contact</Link>
          </nav>
        </div>
        <p className={styles.footerAttribution}>
          © Nighters · Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>
        </p>
      </footer>

      <nav className={`${styles.mobileNav} ${itemCount > 0 ? styles.mobileNavCartOpen : ""}`} aria-label="Main navigation">
        <Link className={styles.mobileNavItem} href="/" aria-label="Home">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z" /></svg>
          <span>Home</span>
        </Link>
        <button className={styles.mobileNavItem} type="button" onClick={focusMenuSearch} aria-label="Search menu">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></svg>
          <span>Search</span>
        </button>
        <Link className={styles.mobileNavItem} href="/cart" aria-label={`Cart, ${itemCount} items`}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2l2.2 11.2a2 2 0 0 0 2 1.6h8.5a2 2 0 0 0 1.9-1.4L22 8H6" /><circle cx="10" cy="20" r="1" /><circle cx="18" cy="20" r="1" /></svg>
          {itemCount > 0 && <span className={styles.mobileNavBadge}>{itemCount}</span>}
          <span>Cart</span>
        </Link>
        <button
          className={styles.mobileNavItem}
          type="button"
          aria-label="Profile"
          aria-expanded={accountMenuOpen}
          aria-controls="account-menu"
          onClick={() => setAccountMenuOpen((open) => !open)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
          <span>Profile</span>
        </button>
      </nav>

      <Link
        ref={cartBarRef}
        className={`${styles.cartBar} ${freeDeliveryRemaining === 0 ? styles.cartBarUnlocked : ""}`}
        href="/cart"
        data-empty={cartBarEmpty}
        aria-hidden={cartBarEmpty}
        aria-label={`View cart, ${itemCount} items, ₹${orderTotal}`}
        tabIndex={cartBarEmpty ? -1 : 0}
      >
        <div className={`${styles.cartBarContent} ${cartPulse ? styles.cartBarPulse : ""}`} key={cartPulse}>
          <div className={`${styles.deliveryOffer} ${freeDeliveryRemaining === 0 ? styles.deliveryUnlocked : ""}`}>
            <span aria-live="polite">
              {freeDeliveryRemaining > 0
                ? `Add ₹${freeDeliveryRemaining} more for FREE delivery 🚚`
                : "Yay! FREE delivery unlocked 🎉"}
            </span>
            {showDeliverySparkle && (
              <span className={styles.deliverySparkle} key={deliverySparkleKey} aria-hidden="true">✦ ✧ ✦</span>
            )}
          </div>
          <div
            className={styles.deliveryProgress}
            role="progressbar"
            aria-label="Free delivery progress"
            aria-valuemin={0}
            aria-valuemax={FREE_DELIVERY_THRESHOLD_INR}
            aria-valuenow={Math.min(subtotal, FREE_DELIVERY_THRESHOLD_INR)}
          >
            <span
              className={freeDeliveryRemaining === 0 ? styles.deliveryProgressUnlocked : ""}
              style={{ width: `${deliveryProgress}%` }}
            />
          </div>
          <div className={styles.cartBarSummary}>
            <div className={styles.cartBarTotal}>
              <span>
                <span className={styles.cartCountFlip} key={itemCount}>{itemCount}</span>
                {" "}item{itemCount === 1 ? "" : "s"}
              </span>
              <strong>₹{orderTotal}</strong>
            </div>
            <span className={styles.viewCart}>View Cart <span aria-hidden="true">→</span></span>
          </div>
        </div>
      </Link>

      {selectedItem && (
        <div className={styles.overlay} role="presentation" onClick={() => setSelectedItem(null)}>
          <section className={styles.detailSheet} data-flight-origin role="dialog" aria-modal="true" aria-labelledby="detail-title" onClick={(event) => event.stopPropagation()}>
            <button className={styles.closeButton} type="button" onClick={() => setSelectedItem(null)} aria-label="Close details">×</button>
            <span className={styles.kicker}>{selectedItem.quoteOnly ? "CUSTOM ORDER" : "FOOD DETAILS"}</span>
            <h2 id="detail-title">{selectedItem.name}</h2>
            <div className={`${styles.detailArt} ${styles[`tone${selectedArtIndex % 6}`]}`}>
              {selectedItem.imageUrl && !detailImageError ? (
                <img
                  src={selectedItem.imageUrl}
                  alt=""
                  data-flight-image
                  onError={() => setDetailImageError(true)}
                />
              ) : (
                <span data-flight-image aria-hidden="true">{FOOD_ART[selectedArtIndex]}</span>
              )}
            </div>
            <p className={styles.detailCategory}>{itemCategory(selectedItem)}</p>
            <p className={styles.detailDescription}>
              {selectedItem.enquiryMessage || (selectedItem.quoteOnly
                ? "Custom designs and pricing are available on request. Share your preferred size, theme, date and message."
                : selectedItem.description || "Full ingredient details are not available yet.")}
            </p>
            {selectedItem.hasAddons && <p className={styles.detailCategory}>Optional add-ons: Cheese ₹19 · Paneer ₹19</p>}
            <div className={styles.detailPrice}><span>Price</span><strong>{selectedItem.quoteOnly ? "Price on request" : `₹${selectedItem.price}`}</strong></div>
            {selectedItem.quoteOnly ? (
              <button className={styles.detailAction} type="button" onClick={() => enquire(selectedItem)}>Enquire about this item</button>
            ) : (
              <button className={styles.detailAction} type="button" onClick={(event) => { addOrChange(selectedItem, 1, event.currentTarget); setSelectedItem(null); }}>
                Add to cart · ₹{selectedItem.price}
              </button>
            )}
          </section>
        </div>
      )}

      {editingMenuItem && (
        <div className={styles.menuEditorOverlay} role="presentation" onClick={() => setEditingMenuItem(null)}>
          <form
            className={styles.menuEditor}
            role="dialog"
            aria-modal="true"
            aria-labelledby="menu-editor-title"
            onSubmit={saveMenuItemEdit}
            onClick={(event) => event.stopPropagation()}
          >
            <button type="button" className={styles.closeButton} onClick={() => setEditingMenuItem(null)} aria-label="Close menu editor">×</button>
            <span className={styles.kicker}>ADMIN MENU EDIT</span>
            <h2 id="menu-editor-title">{editingMenuItem.name}</h2>
            <label className={styles.menuEditorField}>
              Description
              <textarea
                value={editDescription}
                onChange={(event) => setEditDescription(event.target.value)}
                placeholder="Describe this menu item"
                maxLength={500}
              />
            </label>
            {(editImagePreview || editingMenuItem.imageUrl) ? (
              <img
                className={styles.menuEditorPreview}
                src={editImagePreview || editingMenuItem.imageUrl}
                alt=""
              />
            ) : (
              <div className={styles.menuEditorNoImage}>No product photo uploaded</div>
            )}
            <label className={styles.menuEditorField}>
              Price (₹)
              <input
                type="number"
                min="0"
                step="1"
                value={editPrice}
                disabled={editQuoteOnly}
                onChange={(event) => setEditPrice(event.target.value)}
                placeholder="Enter price"
              />
            </label>
            <label className={styles.menuEditorQuote}>
              <input
                type="checkbox"
                checked={editQuoteOnly}
                onChange={(event) => setEditQuoteOnly(event.target.checked)}
              />
              Price on request
            </label>
            <label className={styles.menuEditorField}>
              Product photo
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif"
                onChange={(event) => setEditImageFile(event.target.files?.[0] || null)}
              />
            </label>
            <p className={styles.menuEditorHint}>JPG, PNG, WebP or AVIF · max 8 MB · stored in Cloudinary</p>
            {menuEditorMessage && <p className={styles.menuEditorError} role="status">{menuEditorMessage}</p>}
            <div className={styles.menuEditorActions}>
              <button type="submit" disabled={savingMenuItem}>
                {savingMenuItem ? "Saving…" : "Save changes"}
              </button>
              <button type="button" className={styles.menuEditorCancel} disabled={savingMenuItem} onClick={() => setEditingMenuItem(null)}>Cancel</button>
            </div>
          </form>
        </div>
      )}

      {showPermissions && (
        <div className={styles.permissionOverlay} role="dialog" aria-modal="true" aria-labelledby="permission-title">
          <section className={styles.permissionCard}>
            <span className={styles.kicker}>WELCOME TO NIGHTERS</span>
            <h2 id="permission-title">Make late nights easier</h2>
            <p>Allow location to show your delivery area and notifications for updates. Your location is looked up with OpenStreetMap.</p>
            <div className={styles.permissionActions}>
              <button type="button" onClick={allowPermissions}>Allow location &amp; notifications</button>
              <button className={styles.laterButton} type="button" onClick={deferPermissions}>Not now</button>
            </div>
          </section>
        </div>
      )}
      {showGoogleLogin && !session && (
        <div className={styles.loginPromptOverlay} role="dialog" aria-modal="true" aria-labelledby="google-login-title">
          <section className={styles.loginPrompt}>
            <button type="button" className={styles.loginClose} onClick={closeGoogleLogin} aria-label="Close sign-in prompt">×</button>
            <span className={styles.kicker}>WELCOME TO NIGHTERS</span>
            <h2 id="google-login-title">Sign in for faster checkout</h2>
            <p>Track orders, save your details and get live delivery updates.</p>
            <GoogleLogin supabase={supabase} onMessage={setAuthMessage} redirectTo={`${typeof window !== "undefined" ? window.location.origin : ""}/login?next=%2F`} />
            {authMessage && <p role="status">{authMessage}</p>}
            <button type="button" className={styles.loginLater} onClick={closeGoogleLogin}>Maybe later</button>
          </section>
        </div>
      )}
    </div>
  );
}

function ProductCard({ item, line, artIndex, isAdmin, onDetail, onEdit, onChange, onEnquire }) {
  const [imageError, setImageError] = useState(false);
  const categoryIndex = artIndex % FOOD_ART.length;
  const price = item.quoteOnly ? "Price on request" : `₹${item.price}`;
  return (
    <article className={styles.foodCard} data-flight-origin>
      <button className={`${styles.foodArt} ${styles[`tone${categoryIndex % 6}`]}`} type="button" onClick={onDetail} aria-label={`View ${item.name} details`}>
        {item.imageUrl && !imageError
          ? <img className={styles.foodImage} src={item.imageUrl} alt="" loading="lazy" data-flight-image onError={() => setImageError(true)} />
          : <span className={styles.foodEmoji} aria-hidden="true" data-flight-image>{FOOD_ART[categoryIndex] || "🎂"}</span>}
        <span className={styles.foodCategory}>{itemCategory(item)}</span>
      </button>
      <div className={styles.foodCardBody}>
        <button className={styles.foodName} type="button" onClick={onDetail}>{item.name}</button>
        {item.description && <p className={styles.foodSummary}>{item.description}</p>}
        <div className={`${styles.foodCardFooter} ${item.quoteOnly ? styles.quoteFooter : ""}`}>
          <span className={styles.foodPrice}>{price}</span>
          {item.quoteOnly ? (
            <button className={styles.addButton} type="button" onClick={onEnquire}>Enquire</button>
          ) : line ? (
            <div className={styles.quantity}>
              <button type="button" onClick={(event) => onChange(-1, event.currentTarget)} aria-label={`Remove one ${item.name}`}>−</button>
              <span>{line.quantity}</span>
              <button type="button" onClick={(event) => onChange(1, event.currentTarget)} disabled={line.quantity >= 50} aria-label={`Add one ${item.name}`}>+</button>
            </div>
          ) : (
            <button className={styles.addButton} type="button" onClick={(event) => onChange(1, event.currentTarget)}>Add</button>
          )}
        </div>
        {isAdmin && <button className={styles.adminMenuEdit} type="button" onClick={onEdit}>Edit price &amp; photo</button>}
      </div>
    </article>
  );
}
