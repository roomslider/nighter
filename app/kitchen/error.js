"use client";

import StaffPageError from "../staff/staff-page-error";

export default function KitchenError({ error, reset }) {
  return <StaffPageError error={error} reset={reset} />;
}
