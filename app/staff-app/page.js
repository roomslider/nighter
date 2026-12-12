import Link from "next/link";

export const metadata = {
  title: "Nighters Staff",
  description: "Kitchen and rider staff sign-in for Nighters."
};

export default function StaffAppPage() {
  return (
    <main className="portal">
      <section className="portal-card">
        <p className="portal-muted">Nighters team</p>
        <h1>Staff sign in</h1>
        <p>Choose your assigned staff area to continue.</p>
        <nav className="portal-form" aria-label="Staff role">
          <Link href="/kitchen">Kitchen</Link>
          <Link href="/rider">Rider</Link>
        </nav>
      </section>
    </main>
  );
}
