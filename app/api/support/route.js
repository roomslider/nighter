import { requireCustomer } from "../../../lib/auth.js";
import { jsonError, readJson } from "../../../lib/http.js";
import { getSupabaseAdmin } from "../../../lib/supabase-admin.js";
import {
  createSupportTicket,
  postSupportTicketMessage,
  validateSupportMessage,
  validateSupportSubject
} from "../../../lib/support.js";

export const runtime = "nodejs";

const UUID_PATTERN = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

function supportRpcError(error) {
  if (error.code === "P0002") return jsonError("Support ticket or order not found.", 404);
  if (error.code === "22023") return jsonError("Support message is invalid.", 400);
  return null;
}

export async function GET(request) {
  const access = await requireCustomer(request);
  if (access.response) return access.response;
  const url = new URL(request.url);
  const ticketId = url.searchParams.get("ticketId");

  try {
    const supabase = getSupabaseAdmin();
    if (!ticketId) {
      const { data, error } = await supabase
        .from("support_tickets")
        .select("id,customer_id,order_id,subject,status,priority,created_at,updated_at")
        .eq("customer_id", access.user.id)
        .order("updated_at", { ascending: false });
      if (error) throw error;
      return Response.json({ tickets: data || [] }, { headers: { "Cache-Control": "no-store" } });
    }
    if (!UUID_PATTERN.test(ticketId)) return jsonError("Choose a valid support ticket.", 400);

    const { data: ticket, error: ticketError } = await supabase
      .from("support_tickets")
      .select("id,customer_id,order_id,subject,status,priority,created_at,updated_at")
      .eq("id", ticketId)
      .eq("customer_id", access.user.id)
      .maybeSingle();
    if (ticketError) throw ticketError;
    if (!ticket) return jsonError("Support ticket not found.", 404);
    const { data: messages, error: messagesError } = await supabase
      .from("support_ticket_messages")
      .select("id,ticket_id,sender_id,sender_role,body,created_at")
      .eq("ticket_id", ticketId)
      .order("created_at");
    if (messagesError) throw messagesError;
    return Response.json({ ticket, messages: messages || [] }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load customer support tickets:", error.message);
    return jsonError("Could not load support tickets.", 500);
  }
}

export async function POST(request) {
  const access = await requireCustomer(request);
  if (access.response) return access.response;
  const input = await readJson(request);
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return jsonError("Support request is required.", 400);
  }
  if (!validateSupportMessage(input.body)) {
    return jsonError("Message must be between 1 and 2000 characters.", 400);
  }
  if (input.ticketId !== undefined &&
      (typeof input.ticketId !== "string" || !UUID_PATTERN.test(input.ticketId))) {
    return jsonError("Choose a valid support ticket.", 400);
  }
  if (input.ticketId === undefined && !validateSupportSubject(input.subject)) {
    return jsonError("Subject must be between 2 and 120 characters.", 400);
  }
  if (input.ticketId === undefined && input.orderId !== undefined &&
      (typeof input.orderId !== "string" || !UUID_PATTERN.test(input.orderId))) {
    return jsonError("Choose a valid order.", 400);
  }

  try {
    const supabase = getSupabaseAdmin();
    if (input.ticketId !== undefined) {
      const message = await postSupportTicketMessage(supabase, {
        ticketId: input.ticketId,
        senderId: access.user.id,
        senderRole: "customer",
        body: input.body
      });
      return Response.json({ message });
    }
    const result = await createSupportTicket(supabase, {
      customerId: access.user.id,
      subject: input.subject,
      body: input.body,
      orderId: input.orderId
    });
    return Response.json({ ticket: result.ticket }, { status: 201 });
  } catch (error) {
    console.error("Could not save customer support request:", error.message);
    const response = supportRpcError(error);
    return response || jsonError("Could not save the support request.", 500);
  }
}
