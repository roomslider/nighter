"use client";

import { useEffect } from "react";

export default function StaffPageError({ error, reset }) {
  const errorMessage = error instanceof Error ? error.message : "";

  useEffect(() => {
    console.error("Staff page failed to load:", error);
  }, [error]);

  return (
    <main className="portal">
      <section className="portal-card">
        <h1>This page couldn't load</h1>
        <p>Retry to reload the order board.</p>
        {errorMessage && <p className="portal-muted">Details: {errorMessage}</p>}
        {error.digest && <p className="portal-muted">Error reference: {error.digest}</p>}
        <div className="portal-form">
          <button type="button" onClick={reset}>Try again</button>
        </div>
      </section>
    </main>
  );
}
