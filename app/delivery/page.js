import LegalPage from "../legal-page.jsx";

export const metadata = {
  title: "Delivery Policy",
  description: "Delivery areas, address requirements, and rider delivery information for Nighters orders in Indore.",
  alternates: { canonical: "/delivery" }
};

export default function DeliveryPage() {
  return (
    <LegalPage title="Delivery Policy">
      <h2>Service area</h2>
      <p>
        Nighters currently accepts deliveries in serviceable areas of Indore. Delivery
        availability is confirmed using the location pin entered at checkout.
      </p>
      <h2>Delivery and handoff</h2>
      <p>
        A ₹29 delivery fee applies when the items subtotal before coupon discounts is below ₹199;
        delivery is free at ₹199 or above. Any handling charge is shown separately at checkout.
        Nighters arranges delivery using its riders. Keep your phone available and provide accurate
        delivery instructions so the rider can complete the handoff.
      </p>
      <h2>Delays or delivery problems</h2>
      <p>
        Preparation, weather, traffic, and location access may affect delivery time. Contact
        support if your order is delayed or cannot be handed over. Undelivered paid orders can
        be reviewed under the Refund Policy.
      </p>
      <p>
        Support: <a href="tel:+919131181848">9131181848</a> ·
        {" "}<a href="mailto:hariomchoudhary0007@gmail.com">hariomchoudhary0007@gmail.com</a>
      </p>
    </LegalPage>
  );
}
