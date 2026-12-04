export const runtime = "nodejs";

export function GET() {
  const configured = {
    supabase: Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
      process.env.SUPABASE_SERVICE_ROLE_KEY
    ),
    razorpay: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
    whatsapp: Boolean(
      process.env.WHATSAPP_ACCESS_TOKEN &&
      process.env.WHATSAPP_PHONE_NUMBER_ID &&
      process.env.WHATSAPP_RECIPIENT_PHONE &&
      process.env.WHATSAPP_TEMPLATE_NAME
    )
  };

  return Response.json({
    status: Object.values(configured).every(Boolean) ? "ready" : "needs_configuration",
    configured
  });
}
