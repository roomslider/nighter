"use client";

import { useCallback, useEffect, useState } from "react";

export default function StaffReviews({ accessToken }) {
  const [reviews, setReviews] = useState([]);
  const [message, setMessage] = useState("");

  const loadReviews = useCallback(async () => {
    try {
      const response = await fetch("/api/reviews", {
        headers: { Authorization: `Bearer ${accessToken}` },
        cache: "no-store"
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load reviews.");
      setReviews(body.reviews || []);
      setMessage("");
    } catch (error) {
      setMessage(error.message || "Could not load reviews.");
    }
  }, [accessToken]);

  useEffect(() => {
    loadReviews();
  }, [loadReviews]);

  return (
    <section className="portal-list">
      <h2>Customer reviews</h2>
      {reviews.length ? reviews.map((review) => (
        <article className="portal-card portal-review" key={review.id}>
          <strong aria-label={`${review.rating} out of 5 stars`}>
            {"★".repeat(review.rating)}{"☆".repeat(5 - review.rating)}
          </strong>
          {review.review && <p>{review.review.slice(0, 240)}</p>}
          {review.rider_rating && (
            <p>
              Rider: {"★".repeat(review.rider_rating)}{"☆".repeat(5 - review.rider_rating)}
              {review.rider_review && ` · ${review.rider_review.slice(0, 240)}`}
            </p>
          )}
        </article>
      )) : <p className="portal-muted">No customer reviews yet.</p>}
      {message && <p role="status" className="portal-muted">{message}</p>}
    </section>
  );
}
