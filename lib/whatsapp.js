export function isWhatsAppConfigured() {
  return Boolean(
    process.env.WHATSAPP_ACCESS_TOKEN &&
    process.env.WHATSAPP_PHONE_NUMBER_ID &&
    process.env.WHATSAPP_RECIPIENT_PHONE &&
    process.env.WHATSAPP_TEMPLATE_NAME
  );
}

export async function notifyRestaurant(order) {
  if (!isWhatsAppConfigured()) {
    throw new Error("WhatsApp Business template settings are not configured.");
  }

  const summary = [
    `Order ${order.order_number}`,
    ...order.items.map((item) => `${item.quantity} x ${item.name} — ₹${item.line_total_inr}`),
    `Subtotal ₹${order.subtotal_inr}`,
    `Delivery ₹${order.delivery_fee_inr}`,
    `Total ₹${order.total_inr}`
  ].join("\n");

  const version = process.env.WHATSAPP_GRAPH_API_VERSION || "v22.0";
  const response = await fetch(
    `https://graph.facebook.com/${version}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: process.env.WHATSAPP_RECIPIENT_PHONE,
        type: "template",
        template: {
          name: process.env.WHATSAPP_TEMPLATE_NAME,
          language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE || "en" },
          components: [{
            type: "body",
            parameters: [{ type: "text", text: summary }]
          }]
        }
      }),
      cache: "no-store"
    }
  );

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`WhatsApp notification failed (${response.status}): ${body}`);
  }

  return response.json();
}
