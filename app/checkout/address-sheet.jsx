"use client";

import { useEffect, useState } from "react";
import styles from "./checkout.module.css";

const ADDRESS_TYPES = [
  ["home", "Home"],
  ["work", "Work"],
  ["college", "College"],
  ["pg", "PG"],
  ["hostel", "Hostel"],
  ["other", "Other"]
];

function validateAddress(form) {
  const errors = {};
  if (!form.house.trim()) errors.house = "Enter your flat, house, or building.";
  if (form.name.trim().length < 2) errors.name = "Enter the receiver's name.";
  if (!/^[6-9]\d{9}$/.test(form.phone)) errors.phone = "Enter a valid 10-digit Indian mobile number.";
  return errors;
}

export default function AddressSheet({
  location,
  initialAddress,
  profileName,
  profilePhone,
  onBack,
  onSave,
  onToast
}) {
  const [form, setForm] = useState({
    type: "home",
    house: "",
    floor: "",
    landmark: "",
    name: profileName || "",
    phone: profilePhone || ""
  });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!initialAddress) return;
    setForm((current) => ({
      type: initialAddress.type || current.type,
      house: initialAddress.house || initialAddress.flatRoom || current.house,
      floor: initialAddress.floor || current.floor,
      landmark: initialAddress.landmark || current.landmark,
      name: initialAddress.name || current.name,
      phone: initialAddress.phone || current.phone
    }));
  }, [initialAddress]);

  useEffect(() => {
    setForm((current) => ({
      ...current,
      name: current.name || profileName || "",
      phone: current.phone || profilePhone || ""
    }));
  }, [profileName, profilePhone]);

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: "" }));
  }

  async function submit(event) {
    event.preventDefault();
    const nextErrors = validateAddress(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      onToast("Please fix the highlighted address details.");
      return;
    }

    setSaving(true);
    try {
      await onSave(form);
    } catch (error) {
      onToast(error.message || "Could not save this address.");
    } finally {
      setSaving(false);
    }
  }

  const placeSummary = [location.name, location.shortAddress]
    .filter((part, index, parts) => part && parts.indexOf(part) === index)
    .join(", ");

  return (
    <section className={styles.addressSheet} aria-labelledby="address-sheet-title">
      <div className={styles.sheetHandle} aria-hidden="true" />
      <header className={styles.sheetHeader}>
        <button type="button" className={styles.backButton} onClick={onBack} aria-label="Back to map">
          ‹
        </button>
        <h1 id="address-sheet-title">Address details</h1>
      </header>

      <div className={styles.addressSummary}>
        <strong>{location.name || "Selected area"}</strong>
        <span>{location.fullAddress || placeSummary}</span>
      </div>

      <form className={styles.addressForm} onSubmit={submit} noValidate>
        <fieldset className={styles.addressTypes}>
          <legend>Save this address as</legend>
          <div>
            {ADDRESS_TYPES.map(([value, label]) => (
              <button
                type="button"
                key={value}
                className={form.type === value ? styles.addressTypeSelected : ""}
                aria-pressed={form.type === value}
                onClick={() => update("type", value)}
              >
                {label}
              </button>
            ))}
          </div>
        </fieldset>

        <label className={`${styles.floatingField} ${errors.house ? styles.invalidField : ""}`}>
          <input
            id="address-house"
            autoComplete="address-line1"
            value={form.house}
            onChange={(event) => update("house", event.target.value)}
            placeholder=" "
            maxLength={120}
            aria-invalid={Boolean(errors.house)}
            aria-describedby={errors.house ? "address-house-error" : undefined}
          />
          <span>Flat/House no./Building *</span>
          {errors.house && <small id="address-house-error">{errors.house}</small>}
        </label>

        <label className={styles.floatingField}>
          <input
            id="address-floor"
            value={form.floor}
            onChange={(event) => update("floor", event.target.value)}
            placeholder=" "
            maxLength={60}
          />
          <span>Floor (optional)</span>
        </label>

        <label className={styles.floatingField}>
          <input
            id="address-landmark"
            value={form.landmark}
            onChange={(event) => update("landmark", event.target.value)}
            placeholder=" "
            maxLength={120}
          />
          <span>Nearby landmark (optional)</span>
        </label>

        <label className={`${styles.floatingField} ${errors.name ? styles.invalidField : ""}`}>
          <input
            id="address-name"
            autoComplete="name"
            value={form.name}
            onChange={(event) => update("name", event.target.value)}
            placeholder=" "
            maxLength={80}
            aria-invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? "address-name-error" : undefined}
          />
          <span>Receiver name *</span>
          {errors.name && <small id="address-name-error">{errors.name}</small>}
        </label>

        <label className={`${styles.floatingField} ${errors.phone ? styles.invalidField : ""}`}>
          <input
            id="address-phone"
            type="tel"
            inputMode="numeric"
            autoComplete="tel"
            value={form.phone}
            onChange={(event) => update("phone", event.target.value.replace(/\D/g, "").slice(0, 10))}
            placeholder=" "
            maxLength={10}
            aria-invalid={Boolean(errors.phone)}
            aria-describedby={errors.phone ? "address-phone-error" : undefined}
          />
          <span>Phone number *</span>
          {errors.phone && <small id="address-phone-error">{errors.phone}</small>}
        </label>

        <button className={styles.primaryButton} type="submit" disabled={saving}>
          {saving ? "Saving address…" : "Save address"}
        </button>
      </form>
    </section>
  );
}
