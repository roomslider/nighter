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
import { formatNominatimLocation } from "../lib/geocoding.js";
import GoogleOneTap from "./auth/google-one-tap";

const FOOD_ART = ["🥟", "🍔", "🌯", "🥪", "🍫", "🍜", "🍝", "🍟", "🥟", "🧀", "🍕", "🍫", "🥖", "🥤", "☕", "🍱"];
const CATEGORY_ART = ["🌙", "🍜", "🥪", "🍟", "🍰", "🥤", "🍔", "✨"];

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
  const [selectedCategory, setSelectedCategory] = useState("all");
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
  const [location, setLocation] = useState({ primary: "Location not set", secondary: "Allow access to show your area" });
  const [locating, setLocating] = useState(false);
  const [showAddressSheet, setShowAddressSheet] = useState(false);
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [addressLoadError, setAddressLoadError] = useState("");
  const [showWelcome, setShowWelcome] = useState(false);
  const [supabase, setSupabase] = useState(null);
  const [session, setSession] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [authMessage, setAuthMessage] = useState("");
  const [currentOrder, setCurrentOrder] = useState(null);
  const [floatingMode, setFloatingMode] = useState("track");
  const floatingTouchStartRef = useRef(null);
  useEffect(() => {
    function focusMenuSearch() {
      searchInputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      searchInputRef.current?.focus();
    }
    window.addEventListener("nighters:focus-menu-search", focusMenuSearch);
    return () => window.removeEventListener("nighters:focus-menu-search", focusMenuSearch);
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
  const floatingBarEmpty = !currentOrder && cartBarEmpty;
  const selectedArtIndex = selectedItem
    ? Math.max(0, menu.flatMap((category) => category.items).findIndex((item) => item.id === selectedItem.id)) % FOOD_ART.length
    : 0;

  useEffect(() => () => {
    if (deliverySparkleTimerRef.current !== null) window.clearTimeout(deliverySparkleTimerRef.current);
  }, []);
  const filteredMenu = useMemo(() => {
    const query = search.trim().toLowerCase();
    return menu
      .filter((category) => selectedCategory === "all" || category.name === selectedCategory)
      .map((category) => ({
        ...category,
        items: category.items.filter((item) =>
          !query ||
          item.name.toLowerCase().includes(query) ||
          item.subcategory.toLowerCase().includes(query) ||
          category.name.toLowerCase().includes(query)
        )
      }));
  }, [menu, search, selectedCategory]);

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
          enableHighAccuracy: true,
          timeout: 20000,
          maximumAge: 0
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
      const nextLocation = formatNominatimLocation(result);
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
      if (localStorage.getItem("nighters-welcome-seen") !== "yes") {
        setShowWelcome(true);
      } else if (localStorage.getItem("nighters-location-enabled") === "yes") {
        requestLocation();
      }
    } catch (error) {
      console.warn("Could not restore location preferences.", error);
      setShowWelcome(true);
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
    }).catch((error) => {
      console.error("Could not check the saved sign-in session.", error);
      setAuthReady(true);
    });
    const { data: listener } = client.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setAuthReady(true);
    });
    return () => listener.subscription.unsubscribe();
  }, [requestLocation]);

  useEffect(() => {
    if (!session?.access_token) {
      setSavedAddresses([]);
      setAddressLoadError("");
      return undefined;
    }

    let active = true;
    fetch("/api/profile", {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: "no-store"
    }).then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not load saved addresses.");
      if (active) {
        setSavedAddresses(Array.isArray(result.profile?.addresses) ? result.profile.addresses : []);
        setAddressLoadError("");
      }
    }).catch((error) => {
      if (active) setAddressLoadError(error.message || "Could not load saved addresses.");
    });

    return () => { active = false; };
  }, [session?.access_token]);

  useEffect(() => {
    if (!session?.access_token) {
      setCurrentOrder(null);
      setFloatingMode("cart");
      return undefined;
    }

    let active = true;
    const activeStatuses = new Set([
      "pending_payment",
      "placed",
      "accepted",
      "preparing",
      "ready",
      "picked_up",
      "out_for_delivery"
    ]);

    const loadCurrentOrder = async () => {
      try {
        const response = await fetch("/api/orders", {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store"
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Could not load current order.");
        if (!active) return;
        const nextOrder = Array.isArray(result.orders)
          ? result.orders.find((order) => activeStatuses.has(order.status))
          : null;
        setCurrentOrder(nextOrder || null);
        setFloatingMode(nextOrder ? "track" : "cart");
      } catch (error) {
        if (active) {
          console.warn("Could not load the current order.", error);
          setCurrentOrder(null);
        }
      }
    };

    loadCurrentOrder();
    const refresh = window.setInterval(loadCurrentOrder, 30_000);
    return () => {
      active = false;
      window.clearInterval(refresh);
    };
  }, [session?.access_token]);

  const role = session?.user?.app_metadata?.role;
  const staffDashboard = role === "kitchen" || role === "rider"
    ? dashboardPathForRole(role)
    : null;
  useEffect(() => {
    if (staffDashboard) router.replace(staffDashboard);
  }, [router, staffDashboard]);

  useEffect(() => {
    if (!selectedItem && !editingMenuItem && !showAddressSheet) return undefined;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") {
        setSelectedItem(null);
        setEditingMenuItem(null);
        setShowAddressSheet(false);
      }
    };
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [selectedItem, editingMenuItem, showAddressSheet]);

  useEffect(() => {
    if (!editImageFile || !editingMenuItem) {
      setEditImagePreview("");
      return undefined;
    }
    const preview = URL.createObjectURL(editImageFile);
    setEditImagePreview(preview);
    return () => URL.revokeObjectURL(preview);
  }, [editImageFile, editingMenuItem]);

  function dismissWelcome() {
    try {
      localStorage.setItem("nighters-welcome-seen", "yes");
    } catch (error) {
      console.warn("Could not save welcome preferences.", error);
    }
    setShowWelcome(false);
  }

  function chooseSavedAddress(address, index) {
    const house = address.house || address.flatRoom || "";
    const area = address.area || address.address || address.fullAddress || "";
    const nextLocation = {
      primary: area || `${address.label || "Saved"} address`,
      secondary: [house, address.floor, address.landmark && `Near ${address.landmark}`].filter(Boolean).join(", "),
      hasHouseNumber: Boolean(house)
    };
    setLocation(nextLocation);
    try {
      localStorage.setItem("nighters-selected-profile-address-v1", String(index));
      localStorage.removeItem("nighters-checkout-address-v1");
      localStorage.setItem("nighters-delivery-area", JSON.stringify(nextLocation));
      setAddressLoadError("");
      setShowAddressSheet(false);
    } catch (error) {
      console.warn("Could not save the selected delivery address.", error);
      setAddressLoadError("This address is selected for now, but could not be saved on this device.");
    }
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

  function handleFloatingTouchStart(event) {
    floatingTouchStartRef.current = event.touches[0]?.clientX ?? null;
  }

  function handleFloatingTouchEnd(event) {
    if (floatingTouchStartRef.current === null) return;
    const endX = event.changedTouches[0]?.clientX;
    if (!Number.isFinite(endX)) return;
    const distance = endX - floatingTouchStartRef.current;
    floatingTouchStartRef.current = null;
    if (Math.abs(distance) < 36) return;
    if (distance < 0 && currentOrder) setFloatingMode("cart");
    if (distance > 0 && currentOrder) setFloatingMode("track");
  }

  function currentOrderStatusLabel(status) {
    const labels = {
      pending_payment: "Payment pending",
      placed: "Order received",
      accepted: "Order accepted",
      preparing: "Being prepared",
      ready: "Ready for pickup",
      picked_up: "Rider picked up",
      out_for_delivery: "Out for delivery"
    };
    return labels[status] || "Track order";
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
    <div className={`${styles.home} customerTheme`}>
      <GoogleOneTap
        supabase={supabase}
        enabled={authReady && !session}
        onMessage={setAuthMessage}
      />
      {authMessage && !showWelcome && <p className={styles.signInMessage} role="status">{authMessage}</p>}
      <header className={styles.header}>
        <div className={styles.headerTop}>
          <Link className={styles.brand} href="/" aria-label="Nighters home">
            <img src="/Gemini_Generated_Image_ro5v2rro5v2rro5v.jpeg" alt="" />
            <span>Nighters</span>
          </Link>
          <span className={styles.deliveryPromise}>Late-night delivery · Indore</span>
          <Link className={styles.profileButton} href="/profile" aria-label="Profile">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="8" r="3.3" />
              <path d="M5 20c.7-3.5 3.1-5.3 7-5.3s6.3 1.8 7 5.3" />
            </svg>
          </Link>
        </div>
        <button className={styles.location} type="button" onClick={() => setShowAddressSheet(true)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>
          <span>
            <small>Deliver to</small>
            <strong>{location.primary}</strong>
            <small>{location.secondary}</small>
            {location.hasHouseNumber === false && location.primary !== "Location not set" && (
              <small>Add a house or flat number at checkout.</small>
            )}
          </span>
          <span className={styles.chevron} aria-hidden="true">⌄</span>
        </button>
      </header>
      {showAddressSheet && (
        <div className={styles.addressOverlay} role="presentation" onClick={() => setShowAddressSheet(false)}>
          <section
            className={styles.addressSheet}
            role="dialog"
            aria-modal="true"
            aria-labelledby="address-sheet-title"
            onClick={(event) => event.stopPropagation()}
          >
            <button type="button" className={styles.closeButton} onClick={() => setShowAddressSheet(false)} aria-label="Close address selector">×</button>
            <span className={styles.kicker}>DELIVERY LOCATION</span>
            <h2 id="address-sheet-title">Where should we deliver?</h2>
            <button
              type="button"
              className={styles.currentLocationChoice}
              onClick={async () => {
                await requestLocation();
                setShowAddressSheet(false);
              }}
              disabled={locating}
            >
              <span className={styles.addressChoiceIcon} aria-hidden="true">⌖</span>
              <span><strong>{locating ? "Finding your location…" : "Use current location"}</strong><small>Get your delivery area from GPS</small></span>
              <span aria-hidden="true">→</span>
            </button>
            {session ? (
              <>
                <h3 className={styles.savedAddressTitle}>Saved addresses</h3>
                {savedAddresses.length ? (
                  <div className={styles.savedAddressList}>
                    {savedAddresses.map((address, index) => (
                      <button
                        key={`${address.type}-${address.label}-${address.house || address.flatRoom}-${index}`}
                        type="button"
                        className={styles.savedAddressChoice}
                        onClick={() => chooseSavedAddress(address, index)}
                      >
                        <span className={styles.addressChoiceIcon} aria-hidden="true">{address.type === "work" || address.type === "office" ? "⌂" : "⌖"}</span>
                        <span>
                          <strong>{address.label || address.type || "Saved address"}{address.area ? ` · ${address.area}` : ""}</strong>
                          <small>{[address.house || address.flatRoom, address.floor, address.landmark && `Near ${address.landmark}`].filter(Boolean).join(", ")}</small>
                          {address.isDefault && <small className={styles.defaultAddressLabel}>Default address</small>}
                        </span>
                        <span aria-hidden="true">→</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className={styles.emptyAddressMessage}>No saved addresses yet. Add one from your profile.</p>
                )}
                {addressLoadError && <p className={styles.addressError} role="alert">{addressLoadError}</p>}
                <Link className={styles.manageAddresses} href="/profile" onClick={() => setShowAddressSheet(false)}>Manage saved addresses</Link>
              </>
            ) : (
              <div className={styles.addressSignIn}>
                <p>Sign in to choose one of your saved delivery addresses.</p>
                <Link href="/login?next=%2Fprofile" onClick={() => setShowAddressSheet(false)}>Sign in</Link>
              </div>
            )}
          </section>
        </div>
      )}

      <div className={styles.toolbar}>
        <label className={styles.searchWrap} htmlFor="menu-search">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></svg>
          <input id="menu-search" ref={searchInputRef} type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search biryani, rolls, maggi…" aria-label="Search menu" />
          {search && <button type="button" onClick={() => setSearch("")} aria-label="Clear search">×</button>}
        </label>
        <nav className={styles.tabs} aria-label="Menu categories">
          <button
            className={selectedCategory === "all" ? styles.activeTab : ""}
            type="button"
            onClick={() => setSelectedCategory("all")}
          >
            <span aria-hidden="true">✦</span> All
          </button>
          {menu.map((category, index) => (
            <button
              className={selectedCategory === category.name ? styles.activeTab : ""}
              key={category.name}
              type="button"
              onClick={() => setSelectedCategory(category.name)}
            >
              <span aria-hidden="true">{CATEGORY_ART[(index + 1) % CATEGORY_ART.length]}</span>
              {category.name.replace(/ \(.*/, "")}
            </button>
          ))}
        </nav>
      </div>

      <section className={styles.offerRail} aria-label="Delivery offers">
        <article className={`${styles.offerCard} ${styles.offerDelivery}`}>
          <span>FREE DELIVERY</span>
          <strong>On orders of ₹199 or more</strong>
          <small>{freeDeliveryRemaining ? `₹${freeDeliveryRemaining} away on your current cart` : "Unlocked on your current cart"}</small>
        </article>
        <article className={`${styles.offerCard} ${styles.offerCoupon}`}>
          <span>GOT A COUPON?</span>
          <strong>Apply it at checkout</strong>
          <small>See your eligible savings before you pay</small>
        </article>
        <article className={`${styles.offerCard} ${styles.offerNight}`}>
          <span>OPEN LATE</span>
          <strong>Your night-shift cravings, sorted</strong>
          <small>Freshly prepared by Nighters in Indore</small>
        </article>
      </section>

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
            <Link href="/flowchart">Site flowchart</Link>
          </nav>
        </div>
        <p className={styles.footerAttribution}>
          © Nighters · Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>
        </p>
      </footer>

      <Link
        ref={cartBarRef}
        className={`${styles.cartBar} ${floatingMode === "track" && currentOrder ? styles.trackBar : ""} ${floatingMode === "cart" && freeDeliveryRemaining === 0 ? styles.cartBarUnlocked : ""}`}
        href={floatingMode === "track" && currentOrder ? "/current-order" : "/cart"}
        data-empty={floatingBarEmpty}
        aria-hidden={floatingBarEmpty}
        aria-label={floatingMode === "track" && currentOrder
          ? `Track order ${currentOrder.order_number}`
          : `View cart, ${itemCount} items, ₹${orderTotal}`}
        tabIndex={floatingBarEmpty ? -1 : 0}
        onTouchStart={handleFloatingTouchStart}
        onTouchEnd={handleFloatingTouchEnd}
      >
        <div className={`${styles.cartBarContent} ${cartPulse ? styles.cartBarPulse : ""}`} key={cartPulse}>
          {floatingMode === "track" && currentOrder ? (
            <>
              <div className={styles.trackProgress} aria-hidden="true"><span /></div>
              <div className={styles.trackBarSummary}>
                <div className={styles.trackBarInfo}>
                  <span className={styles.trackDot} aria-hidden="true" />
                  <div>
                    <strong>{currentOrderStatusLabel(currentOrder.status)}</strong>
                    <small>Order {currentOrder.order_number}</small>
                  </div>
                </div>
                <span className={styles.viewCart}>Track <span aria-hidden="true">→</span></span>
              </div>
            </>
          ) : (
            <>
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
                <div className={styles.cartBarInfo}>
                  <div className={styles.cartBarTotal}>
                    <span>
                      <span className={styles.cartCountFlip} key={itemCount}>{itemCount}</span>
                      {" "}item{itemCount === 1 ? "" : "s"}
                    </span>
                    <strong>₹{orderTotal}</strong>
                  </div>
                  <div className={`${styles.deliveryOffer} ${freeDeliveryRemaining === 0 ? styles.deliveryUnlocked : ""}`}>
                    <span aria-live="polite">
                      {freeDeliveryRemaining > 0
                        ? `₹${freeDeliveryRemaining} to free delivery`
                        : "Free delivery unlocked"}
                    </span>
                    {showDeliverySparkle && (
                      <span className={styles.deliverySparkle} key={deliverySparkleKey} aria-hidden="true">✦ ✧ ✦</span>
                    )}
                  </div>
                </div>
                <span className={styles.viewCart}>View cart <span aria-hidden="true">→</span></span>
              </div>
            </>
          )}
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

      {showWelcome && !session && (
        <div className={styles.welcomeOverlay} role="dialog" aria-modal="true" aria-labelledby="welcome-title">
          <section className={styles.welcomeCard}>
            <img className={styles.welcomeLogo} src="/Gemini_Generated_Image_ro5v2rro5v2rro5v.jpeg" alt="" />
            <span className={styles.kicker}>WELCOME TO NIGHTERS</span>
            <h2 id="welcome-title">Late-night cravings, meet your new favourite stop.</h2>
            <p>Nighters brings Indore comforting food, cakes and treats for the hours when cravings don’t wait. Pick what sounds good, add your delivery address and we’ll take it from there.</p>
            <p className={styles.welcomeHint}>Google sign-in may appear automatically if it’s available in your browser. You can browse without signing in.</p>
            {authMessage && <p className={styles.signInMessage} role="status">{authMessage}</p>}
            <div className={styles.welcomeActions}>
              <button type="button" onClick={dismissWelcome}>Explore the menu</button>
              <button
                type="button"
                className={styles.welcomeSecondary}
                onClick={() => {
                  dismissWelcome();
                  setShowAddressSheet(true);
                }}
              >
                Choose delivery location
              </button>
            </div>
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
  const declaredVeg = item.isVeg ?? item.is_veg ?? item.vegetarian;
  const declaredType = item.foodType ?? item.food_type;
  const foodType = typeof declaredVeg === "boolean"
    ? declaredVeg ? "Veg" : "Non-veg"
    : typeof declaredType === "string" && /^(veg|vegetarian|non.?veg|non.?vegetarian)$/i.test(declaredType)
      ? /non/i.test(declaredType) ? "Non-veg" : "Veg"
      : null;
  const unavailable = item.active === false;
  return (
    <article className={`${styles.foodCard} ${unavailable ? styles.unavailableFood : ""}`} data-flight-origin>
      <button className={`${styles.foodArt} ${styles[`tone${categoryIndex % 6}`]}`} type="button" onClick={onDetail} aria-label={`View ${item.name} details`}>
        {item.imageUrl && !imageError
          ? <img className={styles.foodImage} src={item.imageUrl} alt="" loading="lazy" data-flight-image onError={() => setImageError(true)} />
          : <span className={styles.foodEmoji} aria-hidden="true" data-flight-image>{FOOD_ART[categoryIndex] || "🎂"}</span>}
        {foodType && (
          <span className={`${styles.foodType} ${foodType === "Veg" ? styles.vegType : styles.nonVegType}`} aria-label={foodType}>
            <i aria-hidden="true" />{foodType}
          </span>
        )}
        <span className={styles.foodCategory}>{itemCategory(item)}</span>
      </button>
      <div className={styles.foodCardBody}>
        <button className={styles.foodName} type="button" onClick={onDetail}>{item.name}</button>
        {item.description && <p className={styles.foodSummary}>{item.description}</p>}
        <div className={`${styles.foodCardFooter} ${item.quoteOnly ? styles.quoteFooter : ""}`}>
          <span className={styles.foodPrice}>{price}</span>
          {line ? (
            <div className={styles.quantity}>
              <button type="button" onClick={(event) => onChange(-1, event.currentTarget)} aria-label={`Remove one ${item.name}`}>−</button>
              <span>{line.quantity}</span>
              <button type="button" onClick={(event) => onChange(1, event.currentTarget)} disabled={line.quantity >= 50 || unavailable} aria-label={`Add one ${item.name}`}>+</button>
            </div>
          ) : unavailable ? (
            <span className={styles.unavailableBadge}>Unavailable</span>
          ) : item.quoteOnly ? (
            <button className={styles.addButton} type="button" onClick={onEnquire}>Enquire</button>
          ) : (
            <button className={styles.addButton} type="button" onClick={(event) => onChange(1, event.currentTarget)} disabled={unavailable}>ADD</button>
          )}
        </div>
        {isAdmin && <button className={styles.adminMenuEdit} type="button" onClick={onEdit}>Edit price &amp; photo</button>}
      </div>
    </article>
  );
}
