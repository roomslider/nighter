"use client";

import { useEffect, useState } from "react";

export default function OrderReview({ orderId, accessToken }) {
  const [review, setReview] = useState(null);
  const [eligible, setEligible] = useState(false);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`/api/reviews?orderId=${encodeURIComponent(orderId)}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      cache: "no-store"
    }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load review.");
      if (active) {
        setReview(body.review);
        setEligible(body.eligible);
      }
    }).catch((error) => {
      if (active) setMessage(error.message || "Could not load review.");
    });
    return () => { active = false; };
  }, [accessToken, orderId]);

  async function submitReview(event) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/reviews", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({ orderId, rating, review: comment })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not save review.");
      setReview(body.review);
    } catch (error) {
      setMessage(error.message || "Could not save review.");
    } finally {
      setBusy(false);
    }
  }

  if (!eligible && !review) return null;

  return (
    <section className="portal-card portal-review">
      <h3>{review ? "Your review" : "Rate this order"}</h3>
      {review ? (
        <>
          <p aria-label={`${review.rating} out of 5 stars`}>{"★".repeat(review.rating)}{"☆".repeat(5 - review.rating)}</p>
          {review.review && <p>{review.review}</p>}
          {review.staff_reply && <p className="portal-muted"><strong>Nighters reply:</strong> {review.staff_reply}</p>}
        </>
      ) : (
        <form className="portal-form" onSubmit={submitReview}>
          <label>
            Rating
            <select value={rating} onChange={(event) => setRating(Number(event.target.value))}>
              {[5, 4, 3, 2, 1].map((value) => (
                <option key={value} value={value}>{value} {value === 1 ? "star" : "stars"}</option>
              ))}
            </select>
          </label>
          <textarea
            maxLength={1500}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder="Tell us about your order (optional)"
            aria-label="Review"
          />
          <button disabled={busy}>{busy ? "Saving…" : "Submit review"}</button>
        </form>
      )}
      {message && <p role="status" className="portal-error">{message}</p>}
    </section>
  );
}
