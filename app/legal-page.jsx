import Link from "next/link";

const POLICY_LINKS = [
  ["/terms", "Terms"],
  ["/privacy", "Privacy"],
  ["/refunds", "Refunds"],
  ["/delivery", "Delivery"],
  ["/contact", "Contact"]
];

export default function LegalPage({ title, children }) {
  return (
    <main className="portal legal-page">
      <Link href="/">← Back to Nighters</Link>
      <h1>{title}</h1>
      <p className="portal-muted">Updated December 7, 2026</p>
      <aside className="portal-card legal-notice">
        <strong>Important information is pending.</strong>
        <p>
          Nighters&apos; full legal operator name and postal address, and the partner restaurant&apos;s
          legal name, address, and FSSAI details, have not yet been provided for publication.
          Contact support to confirm seller details before ordering.
        </p>
      </aside>
      <nav className="legal-nav" aria-label="Policies and contact">
        {POLICY_LINKS.map(([href, label]) => <Link href={href} key={href}>{label}</Link>)}
      </nav>
      <article className="legal-copy">{children}</article>
    </main>
  );
}
