import styles from "./order-notifications-prompt.module.css";

export default function OrderNotificationsPrompt({ enabled, busy, onEnable, message = "" }) {
  return (
    <section
      className={`${styles.prompt} ${enabled ? styles.enabled : ""}`}
      aria-label="Order notifications"
      role={enabled ? "status" : undefined}
    >
      <div className={styles.copy}>
        <strong>{enabled ? "Order updates are on" : "Get order updates"}</strong>
        <p>
          {enabled
            ? "You’ll receive important updates on this device."
            : "Allow notifications to follow your order without keeping this page open."}
        </p>
      </div>
      {enabled ? (
        <span className={styles.enabledBadge}>Enabled</span>
      ) : (
        <button
          className={styles.enableButton}
          type="button"
          disabled={busy}
          onClick={onEnable}
        >
          {busy ? "Enabling…" : "Enable alerts"}
        </button>
      )}
      {message && <p className={styles.feedback} role="status">{message}</p>}
    </section>
  );
}
