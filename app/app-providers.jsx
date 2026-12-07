"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { FALLBACK_MENU, normalizeMenu } from "../lib/menu-data.js";

const MenuContext = createContext(null);
const CartContext = createContext(null);

function restoreCart() {
  try {
    const stored = JSON.parse(localStorage.getItem("nighters-cart") || "{}");
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) return {};
    return Object.fromEntries(
      Object.entries(stored)
        .filter(([, line]) =>
          line &&
          typeof line.id === "string" &&
          Number.isInteger(line.quantity) &&
          line.quantity > 0 &&
          line.quantity <= 50
        )
        .map(([id, line]) => [id, {
          id,
          quantity: line.quantity,
          cheese: Boolean(line.cheese),
          paneer: Boolean(line.paneer)
        }])
    );
  } catch (error) {
    console.warn("Could not restore the saved cart.", error);
    return {};
  }
}

export function AppProviders({ children }) {
  const [menu, setMenu] = useState(FALLBACK_MENU);
  const [cart, setCart] = useState({});
  const [cartLoaded, setCartLoaded] = useState(false);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" })
      .catch((error) => console.warn("Could not register the app service worker.", error));
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/menu", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Menu API returned ${response.status}`);
        const result = await response.json();
        if (!Array.isArray(result.categories) || !result.categories.length) {
          throw new Error("Menu API returned no categories.");
        }
        if (active) setMenu(normalizeMenu(result.categories));
      })
      .catch((error) => {
        console.info("Using the built-in Nighters menu until the online menu is available.", error.message);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    setCart(restoreCart());
    setCartLoaded(true);
  }, []);

  useEffect(() => {
    if (!cartLoaded) return;
    try {
      localStorage.setItem("nighters-cart", JSON.stringify(cart));
    } catch (error) {
      console.warn("Could not save the Nighters cart.", error);
    }
  }, [cart, cartLoaded]);

  const setQuantity = useCallback((itemId, quantity) => {
    setCart((current) => {
      if (quantity <= 0) {
        const next = { ...current };
        delete next[itemId];
        return next;
      }
      const previous = current[itemId];
      return {
        ...current,
        [itemId]: {
          id: itemId,
          quantity: Math.min(quantity, 50),
          cheese: previous?.cheese || false,
          paneer: previous?.paneer || false
        }
      };
    });
  }, []);

  const toggleAddon = useCallback((itemId, addon) => {
    setCart((current) => {
      const line = current[itemId];
      if (!line || (addon !== "cheese" && addon !== "paneer")) return current;
      return { ...current, [itemId]: { ...line, [addon]: !line[addon] } };
    });
  }, []);

  const removeItem = useCallback((itemId) => {
    setCart((current) => {
      const next = { ...current };
      delete next[itemId];
      return next;
    });
  }, []);

  const clearCart = useCallback(() => setCart({}), []);
  const updateMenuItem = useCallback((updatedItem) => {
    setMenu((current) => current.map((category) => ({
      ...category,
      items: category.items.map((item) =>
        item.id === updatedItem.id ? { ...item, ...updatedItem } : item
      )
    })));
  }, []);
  const menuValue = useMemo(() => ({ menu, updateMenuItem }), [menu, updateMenuItem]);
  const cartValue = useMemo(
    () => ({ cart, cartLoaded, setQuantity, toggleAddon, removeItem, clearCart }),
    [cart, cartLoaded, setQuantity, toggleAddon, removeItem, clearCart]
  );

  return (
    <MenuContext.Provider value={menuValue}>
      <CartContext.Provider value={cartValue}>{children}</CartContext.Provider>
    </MenuContext.Provider>
  );
}

export function useMenu() {
  const context = useContext(MenuContext);
  if (!context) throw new Error("useMenu must be used inside AppProviders.");
  return context.menu;
}

export function useMenuItemUpdater() {
  const context = useContext(MenuContext);
  if (!context) throw new Error("useMenuItemUpdater must be used inside AppProviders.");
  return context.updateMenuItem;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error("useCart must be used inside AppProviders.");
  return context;
}
