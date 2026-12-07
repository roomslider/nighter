import LegalPage from "../legal-page.jsx";

export const metadata = {
  title: "Cancellation and Refund Policy",
  description: "Nighters cancellation, restaurant rejection, delivery failure, duplicate payment, and order issue refund process.",
  alternates: { canonical: "/refunds" }
};

export default function RefundsPage() {
  return (
    <LegalPage title="Cancellation and Refund Policy">
      <h2>Customer cancellations</h2>
      <p>
        Contact support as soon as possible if you need to cancel. A customer-requested
        cancellation is generally not available once the restaurant has accepted the order or
        started preparation.
      </p>
      <h2>When to contact us about a refund</h2>
      <p>Contact Nighters support for review if:</p>
      <ul>
        <li>The restaurant rejects or cancels a paid order.</li>
        <li>The order cannot be delivered.</li>
        <li>You were charged more than once for the same order.</li>
        <li>An order arrives with verified missing or incorrect items.</li>
      </ul>
      <p>
        Nighters reviews the order and decides the appropriate resolution. Report missing or
        incorrect items as soon as possible and include the order ID and details. A refund is
        issued when approved; online refunds go to the original payment method and may take
        additional time to appear, depending on the payment provider. Cash-on-delivery orders
        that were not paid do not have a payment to refund.
      </p>
      <h2>Contact</h2>
      <p>
        Email <a href="mailto:hariomchoudhary0007@gmail.com">hariomchoudhary0007@gmail.com</a>
        {" "}or call <a href="tel:+919131181848">9131181848</a>. Include your order ID.
      </p>
    </LegalPage>
  );
}
