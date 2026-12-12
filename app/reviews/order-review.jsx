"use client";

import { useEffect, useMemo, useState } from "react";

export default function OrderReview({ orderId, accessToken, items = [] }) {
  const [review, setReview] = useState(null);
  const [savedItemRatings, setSavedItemRatings] = useState({});
  const [eligible, setEligible] = useState(false);
  const [rating, setRating] = useState(5);
  const [itemRatings, setItemRatings] = useState({});
  const [comment, setComment] = useState("");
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
          savedRatings[item.menu_item_id] || 5
        ])));
        if (body.review) {
          setRating(body.review.rating);
          setComment(body.review.review || "");
        }
      }
    }).catch((error) => {
      if (active) setMessage(error.message || "Could not load review.");
    });
    return () => { active = false; };
  }, [accessToken, orderId, uniqueItems]);

  const hasCompleteRatings = uniqueItems.every((item) =>
    Number.isInteger(Number(savedItemRatings[item.menu_item_id]))
  );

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
        body: JSON.stringify({
          orderId,
          rating,
          review: comment,
          itemRatings: uniqueItems.map((item) => ({
            menuItemId: item.menu_item_id,
            rating: Number(itemRatings[item.menu_item_id] || 5)
          }))
        })
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not save review.");
      setReview(body.review);
      const savedRatings = Object.fromEntries(uniqueItems.map((item) => [
        item.menu_item_id,
        Number(itemRatings[item.menu_item_id] || 5)
      ]));
      setSavedItemRatings(savedRatings);
      setMessage("Thanks for rating your order and items.");
    } catch (error) {
      setMessage(error.message || "Could not save review.");
    } finally {
      setBusy(false);
    }
  }

  if (!eligible && !review) return null;

  return (
    <section className="portal-card portal-review">
      <h3>{review && hasCompleteRatings ? "Your review" : "Rate your order"}</h3>
      {review && hasCompleteRatings ? (
        <>
          <p aria-label={`${review.rating} out of 5 stars`}>{"★".repeat(review.rating)}{"☆".repeat(5 - review.rating)}</p>
          {review.review && <p>{review.review}</p>}
        </>
      ) : (
        <form className="portal-form" onSubmit={submitReview}>
          <label>
            Overall order rating
            <select value={rating} onChange={(event) => setRating(Number(event.target.value))}>
              {[5, 4, 3, 2, 1].map((value) => (
                <option key={value} value={value}>{value} {value === 1 ? "star" : "stars"}</option>
              ))}
            </select>
          </label>
          {uniqueItems.map((item) => (
            <label key={item.menu_item_id}>
              {item.name}
              <select
                value={itemRatings[item.menu_item_id] || 5}
                onChange={(event) => setItemRatings((current) => ({
                  ...current,
                  [item.menu_item_id]: Number(event.target.value)
                }))}
              >
                {[5, 4, 3, 2, 1].map((value) => (
                  <option key={value} value={value}>{value} {value === 1 ? "star" : "stars"}</option>
                ))}
              </select>
            </label>
          ))}
          <textarea
            maxLength={300}
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            placeholder="Short comment (optional)"
            aria-label="Review comment"
          />
          <button disabled={busy || uniqueItems.length === 0}>{busy ? "Saving…" : "Submit review"}</button>
        </form>
      )}
      {message && <p role="status" className="portal-muted">{message}</p>}
    </section>
  );
}
