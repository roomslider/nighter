import LegalPage from "../legal-page.jsx";

export const metadata = {
  title: "Terms of Use",
  description: "Terms for ordering through Nighters, including restaurant preparation, payments, delivery, and customer responsibilities.",
  alternates: { canonical: "/terms" }
};

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Use">
      <p>
        Nighters provides an online ordering service connecting customers in Indore with one
        partner restaurant. The partner restaurant prepares the food and issues the food invoice.
        Nighters collects online payments, handles refund requests, and arranges delivery using
        Nighters riders.
      </p>
      <h2>Orders and availability</h2>
      <p>
        Placing an order creates an order request; an order ID alone does not mean the restaurant
        has accepted it. Items are subject to availability. A ₹29 delivery fee applies when the
        items subtotal before coupon discounts is below ₹199; delivery is free at ₹199 or above.
        A handling charge may also apply and will be shown separately at checkout. The total
        payable amount is shown before you place your order.
      </p>
      <h2>Cancellation and order issues</h2>
      <p>
        Contact Nighters support promptly if you need to stop an order before the restaurant
        accepts it. Customer-requested cancellation is generally unavailable after acceptance.
        Restaurant rejection, non-delivery, duplicate charges, and verified wrong or missing
        items can be raised for review under the Refund Policy.
      </p>
      <h2>Food information</h2>
      <p>
        Tell us about an allergy or dietary concern before ordering. Contact support to confirm
        ingredients with the restaurant; Nighters cannot guarantee that food is free from
        cross-contact.
      </p>
      <h2>Contact</h2>
      <p>
        Questions about these terms can be sent to <a href="mailto:hariomchoudhary0007@gmail.com">hariomchoudhary0007@gmail.com</a>
        {" "}or <a href="tel:+919131181848">9131181848</a>.
      </p>
    </LegalPage>
  );
}
