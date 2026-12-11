import { redirect } from "next/navigation";

export const metadata = { title: "Your order · Nighters" };

export default function CheckoutPage() {
  redirect("/cart?checkout=1");
}
