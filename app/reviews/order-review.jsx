"use client";

import { useEffect, useMemo, useState } from "react";
import styles from "./order-review.module.css";

function StarRating({ label, value, onChange, disabled = false }) {
  return (
    <fieldset className={styles.ratingField}>
      <legend>{label}</legend>
      <div className={styles.stars} role="group" aria-label={`${label} rating`}>
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            className={star <= value ? styles.starActive : ""}
            aria-label={`${star} ${star === 1 ? "star" : "stars"}`}
            aria-pressed={value === star}
            disabled={disabled}
            onClick={() => onChange(star)}
          >
            ★
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export default function OrderReview({ orderId, accessToken, items = [], onFinish }) {
  const [review, setReview] = useState(null);
  const [savedItemRatings, setSavedItemRatings] = useState({});
  const [eligible, setEligible] = useState(false);
  const [rating, setRating] = useState(0);
  const [itemRatings, setItemRatings] = useState({});
  const [comment, setComment] = useState("");
  const [riderRating, setRiderRating] = useState(0);
  const [riderReview, setRiderReview] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const uniqueItems = useMemo(() => {
    const seen = new Set();
    return items.filter((item) => {
      if (!item?.menu_item_id || seen.has(item.menu_item_id)) return false;
      seen.add(item.menu_item_id);
      return true;
    });
  }, [items]);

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
        const savedRatings = Object.fromEntries((body.itemRatings || [])
          .map((item) => [item.menu_item_id, item.rating]));
        setSavedItemRatings(savedRatings);
        setItemRatings(Object.fromEntries(uniqueItems.map((item) => [
          item.menu_item_id,
          savedRatings[item.menu_item_id] || 0
        ])));
        if (body.review) {
          setRating(body.review.rating);
          setComment(body.review.review || "");
          setRiderRating(body.review.rider_rating || 0);
          setRiderReview(body.review.rider_review || "");
        }
      }
    }).catch((error) => {
      if (active) setMessage(error.message || "Could not load review.");
    });
    return () => { active = false; };
  }, [accessToken, orderId, uniqueItems]);

  const hasCompleteRatings = uniqueItems.every((item) =>
    Number.isInteger(Number(savedItemRatings[item.menu_item_id])) &&
    Number(savedItemRatings[item.menu_item_id]) >= 1
  ) && Number.isInteger(Number(review?.rating)) &&
    Number(review.rating) >= 1 &&
    Number.isInteger(Number(review?.rider_rating)) &&
    Number(review.rider_rating) >= 1;

  async function submitReview(event) {
    event.preventDefault();
    if (!Number.isInteger(rating) || rating < 1 || rating > 5 ||
        !Number.isInteger(riderRating) || riderRating < 1 || riderRating > 5 ||
        uniqueItems.some((item) => !Number.isInteger(itemRatings[item.menu_item_id]) ||
          itemRatings[item.menu_item_id] < 1 || itemRatings[item.menu_item_id] > 5)) {
      setMessage("Choose a star rating for the order, every food item, and the rider.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/reviews", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({
          orderId,
          rating,
          review: comment,
          riderRating,
          riderReview,
          itemRatings: uniqueItems.map((item) => ({
            menuItemId: item.menu_item_id,
            rating: itemRatings[item.menu_item_id]
          }))
        })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not save review.");
      setReview(body.review);
      const savedRatings = Object.fromEntries(uniqueItems.map((item) => [
        item.menu_item_id,
        itemRatings[item.menu_item_id]
      ]));
      setSavedItemRatings(savedRatings);
      setMessage("Thanks for rating your order and items.");
      onFinish?.();
    } catch (error) {
      setMessage(error.message || "Could not save review.");
    } finally {
      setBusy(false);
    }
  }

  if (!eligible && !review) {
    if (!message) return null;
    return (
      <section className="portal-card portal-review">
        <h3>Order delivered</h3>
        <p role="status" className="portal-muted">{message}</p>
        {onFinish && (
          <button type="button" className={styles.finishButton} onClick={onFinish}>
            Return home
          </button>
        )}
      </section>
    );
  }

  return (
    <section className="portal-card portal-review">
      <h3>{review && hasCompleteRatings ? "Your review" : "Rate your order"}</h3>
      {review && hasCompleteRatings ? (
        <>
          <p aria-label={`${review.rating} out of 5 stars`}>{"★".repeat(review.rating)}{"☆".repeat(5 - review.rating)} · Order</p>
          {uniqueItems.map((item) => (
            <p key={item.menu_item_id} aria-label={`${savedItemRatings[item.menu_item_id]} out of 5 stars`}>
              {item.name}: {"★".repeat(savedItemRatings[item.menu_item_id])}
              {"☆".repeat(5 - savedItemRatings[item.menu_item_id])}
            </p>
          ))}
          <p aria-label={`${review.rider_rating} out of 5 stars`}>
            Rider: {"★".repeat(review.rider_rating)}{"☆".repeat(5 - review.rider_rating)}
          </p>
          {review.review && <p>{review.review}</p>}
          {review.rider_review && <p>{review.rider_review}</p>}
          {onFinish && (
            <button type="button" className={styles.finishButton} onClick={onFinish}>
              Back to home
            </button>
          )}
        </>
      ) : (
        <form className={styles.reviewForm} onSubmit={submitReview}>
          <StarRating label="Overall order" value={rating} onChange={setRating} disabled={busy} />
          {uniqueItems.map((item) => (
            <StarRating
              key={item.menu_item_id}
              label={item.name}
              value={itemRatings[item.menu_item_id] || 0}
              onChange={(value) => setItemRatings((current) => ({
                ...current,
                [item.menu_item_id]: value
              }))}
              disabled={busy}
            />
          ))}
          <StarRating label="Delivery rider" value={riderRating} onChange={setRiderRating} disabled={busy} />
          <textarea
            className={styles.comment}
            maxLength={300}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder="Order comment (optional)"
            aria-label="Order review comment"
          />
          <textarea
            className={styles.comment}
            maxLength={300}
            value={riderReview}
            onChange={(event) => setRiderReview(event.target.value)}
            placeholder="Rider comment (optional)"
            aria-label="Rider review comment"
          />
          {message && <p role="status" className="portal-muted">{message}</p>}
          <div className={styles.actions}>
            <button type="submit" disabled={busy || uniqueItems.length === 0}>
              {busy ? "Saving…" : "Submit review"}
            </button>
            {onFinish && (
              <button type="button" className={styles.skipButton} disabled={busy} onClick={onFinish}>
                Skip and return home
              </button>
            )}
          </div>
        </form>
      )}
      {message && review && hasCompleteRatings && <p role="status" className="portal-muted">{message}</p>}
    </section>
  );
}
