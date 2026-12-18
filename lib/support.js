export const SUPPORT_STATUSES = ["open", "in_progress", "resolved", "closed"];
export const SUPPORT_PRIORITIES = ["low", "normal", "high", "urgent"];

export function validateSupportSubject(value) {
  return typeof value === "string" && value.trim().length >= 2 && value.trim().length <= 120;
}

export function validateSupportMessage(value) {
  return typeof value === "string" && value.trim().length >= 1 && value.trim().length <= 2000;
}

export async function createSupportTicket(supabase, { customerId, subject, body, orderId }) {
  const { data, error } = await supabase.rpc("create_support_ticket", {
    p_customer_id: customerId,
    p_subject: subject.trim(),
    p_body: body.trim(),
    p_order_id: orderId || null
  });
  if (error) throw error;
  return data;
}

export async function postSupportTicketMessage(supabase, { ticketId, senderId, senderRole, body }) {
  const { data, error } = await supabase.rpc("post_support_ticket_message", {
    p_ticket_id: ticketId,
    p_sender_id: senderId,
    p_sender_role: senderRole,
    p_body: body.trim()
  });
  if (error) throw error;
  return data;
}
