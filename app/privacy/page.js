import LegalPage from "../legal-page.jsx";

export const metadata = {
  title: "Privacy Policy",
  description: "How Nighters uses account, delivery, order, location, and payment-status information to fulfill food orders in Indore.",
  alternates: { canonical: "/privacy" }
};

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <p>
        Nighters uses information needed to manage your account, accept and deliver orders,
        process support requests, and protect the service.
      </p>
      <h2>Information used</h2>
      <ul>
        <li>Account and contact information, such as your name, email, and phone number.</li>
        <li>Delivery address, delivery notes, and the location pin you provide for delivery.</li>
        <li>Order contents, order status, payment status, and refund-support records.</li>
        <li>Page-view analytics and browser push-subscription data if you enable notifications.</li>
      </ul>
      <h2>How information is shared</h2>
      <p>
        Order and delivery details are shared with the partner restaurant and Nighters riders as
        needed to prepare and deliver your order. Online payments are processed through Razorpay.
        Nighters also relies on service providers to operate accounts, databases, notifications,
        and the website.
      </p>
      <h2>Location and payment information</h2>
      <p>
        Your delivery location is used to deliver the order and coordinate riders. You can deny
        browser location permission, but checkout requires a delivery location pin. Payment
        credentials are entered through the payment provider; Nighters stores order and payment
        status information needed to manage the transaction.
      </p>
      <h2>Retention and requests</h2>
      <p>
        Information is retained for order support, service operation, security, and applicable
        record-keeping requirements. To ask about, correct, or request deletion of account
        information, contact <a href="mailto:hariomchoudhary0007@gmail.com">hariomchoudhary0007@gmail.com</a>.
      </p>
      <h2>Contact</h2>
      <p>Privacy questions: <a href="tel:+919131181848">9131181848</a>.</p>
    </LegalPage>
  );
}
