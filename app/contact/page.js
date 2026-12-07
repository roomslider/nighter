import LegalPage from "../legal-page.jsx";

export const metadata = {
  title: "Contact and Grievance Support",
  description: "Contact Nighters customer support and grievance officer for order, payment, delivery, privacy, and refund concerns.",
  alternates: { canonical: "/contact" }
};

export default function ContactPage() {
  return (
    <LegalPage title="Contact and Grievance Support">
      <h2>Customer support</h2>
      <p>
        For orders, payments, delivery, or refund requests, contact Nighters and include your
        order ID where applicable.
      </p>
      <ul>
        <li>Phone: <a href="tel:+919131181848">9131181848</a></li>
        <li>Email: <a href="mailto:hariomchoudhary0007@gmail.com">hariomchoudhary0007@gmail.com</a></li>
        <li>Service city: Indore, Madhya Pradesh</li>
      </ul>
      <h2>Grievance contact</h2>
      <p>
        Hariom Choudhary handles grievance requests. Send the issue and order ID to
        <a href="mailto:hariomchoudhary0007@gmail.com"> hariomchoudhary0007@gmail.com</a>
        {" "}or call <a href="tel:+919131181848">9131181848</a>.
      </p>
      <h2>Information still being finalized</h2>
      <p>
        Nighters&apos; full legal operator name and postal address, and the partner restaurant&apos;s
        legal name, address, and FSSAI registration/license number, are not yet published.
        These details should be confirmed and displayed before the service is treated as
        launch-ready.
      </p>
    </LegalPage>
  );
}
