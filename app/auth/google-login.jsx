"use client";

export default function GoogleLogin({ supabase, onMessage, redirectTo, compact = false }) {
  async function signInWithGoogle() {
    if (!supabase) {
      onMessage?.("Google sign-in is not configured yet.");
      return;
    }
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: redirectTo || `${window.location.origin}/login?next=%2Faccount`
      }
    });
    if (error) onMessage?.(error.message);
  }

  return (
    <button type="button" onClick={signInWithGoogle} className={compact ? "googleLoginCompact" : "googleLogin"}>
      <span aria-hidden="true">G</span>
      Continue with Google
    </button>
  );
}
