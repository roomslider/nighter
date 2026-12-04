"use client";

import { useCallback, useEffect, useState } from "react";
import { createBrowserClient } from "@supabase/ssr";

export default function OrderChat({ orderId, accessToken }) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [canSend, setCanSend] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const loadMessages = useCallback(async () => {
    if (!accessToken) return;
    try {
      const response = await fetch(`/api/orders/${orderId}/chat`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store"
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load chat.");
      setMessages(body.messages);
      setCanSend(body.canSend);
      setMessage("");
    } catch (error) {
      setMessage(error.message || "Could not load chat.");
    }
  }, [accessToken, orderId]);

  useEffect(() => {
    if (!expanded || !accessToken) return undefined;
    let active = true;
    const refresh = async () => {
      if (active) await loadMessages();
    };
    refresh();
    const timer = window.setInterval(refresh, 8000);
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    let client;
    let channel;
    if (url && key && accessToken) {
      client = createBrowserClient(url, key);
      client.realtime.setAuth(accessToken);
      channel = client
        .channel(`order-chat-${orderId}`)
        .on("postgres_changes", {
          event: "INSERT",
          schema: "public",
          table: "order_chat_messages",
          filter: `order_id=eq.${orderId}`
        }, refresh)
        .subscribe();
    }
    return () => {
      active = false;
      window.clearInterval(timer);
      if (channel) client.removeChannel(channel);
    };
  }, [accessToken, expanded, loadMessages, orderId]);

  async function sendMessage(event) {
    event.preventDefault();
    if (!draft.trim() || busy || !canSend) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(`/api/orders/${orderId}/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({ body: draft })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not send message.");
      setDraft("");
      await loadMessages();
    } catch (error) {
      setMessage(error.message || "Could not send message.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="portal-card portal-order-chat" onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary>Order chat</summary>
      <div className="portal-order-chat-messages" aria-live="polite">
        {messages.length ? messages.map((entry) => (
          <article className="portal-order-chat-message" key={entry.id}>
            <small>{entry.sender_role} · {new Date(entry.created_at).toLocaleTimeString()}</small>
            <p>{entry.body}</p>
          </article>
        )) : <p className="portal-muted">No messages yet.</p>}
      </div>
      {canSend ? (
        <form className="portal-form" onSubmit={sendMessage}>
          <input
            maxLength={2000}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Write a message"
            aria-label="Write a message"
          />
          <button disabled={busy || !draft.trim()}>{busy ? "Sending…" : "Send"}</button>
        </form>
      ) : <p className="portal-muted">Chat is read-only or closed for this stage.</p>}
      {message && <p role="status" className="portal-error">{message}</p>}
    </details>
  );
}
