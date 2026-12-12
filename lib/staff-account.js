const STAFF_ROLES = new Set(["kitchen", "rider"]);

export function validateStaffAccountInput(input) {
  const email = typeof input?.email === "string" ? input.email.trim().toLowerCase() : "";
  const password = typeof input?.password === "string" ? input.password : "";
  const role = input?.role;

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: "Enter a valid email address." };
  }
  if (!STAFF_ROLES.has(role)) {
    return { error: "Choose kitchen or rider access." };
  }
  if (password.length < 8) {
    return { error: "Use a password with at least 8 characters." };
  }

  return { value: { email, password, role } };
}
