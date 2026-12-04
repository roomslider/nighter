"use client";

import { useCallback, useEffect, useState } from "react";

export default function StaffReviews({ accessToken }) {
  const [reviews, setReviews] = useState([]);
  const [replies, setReplies] = useState({});
  const [message, setMessage] = useState("");
  const [busyId, setBusyId] = useState("");

  const loadReviews = useCallback(async () => {
    try {
      const response = await fetch("/api/reviews", {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store"
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load reviews.");
      setReviews(body.reviews);
      setReplies((current) => {
        const next = { ...current };
        for (const review of body.reviews) {
          if (!(review.id in next)) next[review.id] = review.staff_reply || "";
        }
        return next;
      });
      setMessage("");
    } catch (error) {
      setMessage(error.message || "Could not load reviews.");
    }
  }, [accessToken]);

  useEffect(() => {
    loadReviews();
  }, [loadReviews]);

  async function saveReply(reviewId) {
    setBusyId(reviewId);
    setMessage("");
    try {
      const response = await fetch("/api/reviews", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({ reviewId, reply: replies[reviewId] || "" })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not save reply.");
      await loadReviews();
      setMessage("Reply saved.");
    } catch (error) {
      setMessage(error.message || "Could not save reply.");
    } finally {
      setBusyId("");
    }
  }

  return (
    <section className="portal-list">
      <h2>Customer reviews</h2>
      {reviews.length ? reviews.map((review) => (
        <article className="portal-card portal-review" key={review.id}>
          <div className="portal-row">
            <strong>{review.order_number}</strong>
            <span aria-label={`${review.rating} out of 5 stars`}>
              {"★".repeat(review.rating)}{"☆".repeat(5 - review.rating)}
            </span>
          </div>
          <p className="portal-muted">{new Date(review.created_at).toLocaleString()}</p>
          {review.review && <p>{review.review}</p>}
          <label>
            Reply to customer
            <textarea
              maxLength={1000}
              value={replies[review.id] || ""}
              onChange={(event) => setReplies((current) => ({
                ...current,
                [review.id]: event.target.value
              }))}
              aria-label={`Reply to review for ${review.order_number}`}
            />
          </label>
          <button disabled={busyId === review.id || (replies[review.id] || "").trim().length < 2}
            onClick={() => saveReply(review.id)}>
            {busyId === review.id ? "Saving…" : "Save reply"}
          </button>
        </article>
      )) : <p className="portal-muted">No customer reviews yet.</p>}
      {message && <p role="status" className="portal-muted">{message}</p>}
    </section>
  );
}
