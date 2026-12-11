import Link from "next/link";
import styles from "./flowchart.module.css";

export const metadata = {
  title: "Website guide and page flow",
  description: "A clickable guide to Nighters customer, staff, and support pages."
};

const customerFlow = [
  {
    href: "/",
    title: "Browse the menu",
    detail: "Choose a delivery area, search menu items, and add food to your cart."
  },
  {
    href: "/cart",
    title: "Review and place your order",
    detail: "Adjust items, choose a saved delivery address, review payment, and place the order without leaving this page."
  },
  {
    href: "/checkout",
    title: "Checkout page alias",
    detail: "Checkout is now combined with the cart at /cart; this older route opens that checkout flow."
  },
  {
    href: "/login",
    title: "Sign in if prompted",
    detail: "Use Google, password sign-in, or an email sign-in link. You return to your order afterward."
  },
  {
    href: "/current-order",
    title: "Follow the order",
    detail: "Check order progress, delivery details, and available rider updates."
  }
];

const operationsFlow = [
  {
    href: "/admin",
    title: "Admin manages operations",
    detail: "Review orders and manage the menu, prices, coupons, staff, reviews, and analytics."
  },
  {
    href: "/kitchen",
    title: "Kitchen prepares the order",
    detail: "Staff move incoming orders through new, preparing, and ready."
  },
  {
    href: "/rider",
    title: "Rider completes delivery",
    detail: "Riders manage availability, delivery offers, active deliveries, and delivery history."
  },
  {
    href: "/current-order",
    title: "Customer sees progress",
    detail: "Order status and delivery updates appear in the customer tracking page."
  }
];

const pageGroups = [
  {
    title: "Customer pages",
    routes: [
      ["/", "Home and menu", "Browse categories and items, set a delivery location, and open item details.", "Public"],
      ["/cart", "Cart and checkout", "Edit items, choose a saved address or delivery pin, select payment, and place the order on one route.", "Public"],
      ["/checkout", "Checkout redirect", "Legacy route that opens the checkout step in the combined cart page.", "Redirect"],
      ["/login", "Sign in", "Continue with Google, password sign-in, or an email sign-in link.", "Sign-in"],
      ["/profile", "Profile", "Manage personal details and saved delivery addresses.", "Customer account"],
      ["/account", "Order history", "Review previous orders and reopen available order details.", "Customer account"],
      ["/current-order", "Current order", "See the current order status, delivery information, and available updates.", "Customer account"]
    ]
  },
  {
    title: "Staff and operations",
    routes: [
      ["/admin", "Admin dashboard", "Manage orders, menu and prices, analytics, reviews, coupons, and staff.", "Admin access"],
      ["/kitchen", "Kitchen board", "View kitchen orders and update preparation status.", "Kitchen staff"],
      ["/rider", "Rider dashboard", "Set rider availability and manage delivery offers, active deliveries, and history.", "Rider access"],
      ["/riders", "Rider route alias", "Legacy route that redirects to the rider dashboard.", "Redirect"]
    ]
  },
  {
    title: "Support and policies",
    routes: [
      ["/contact", "Contact and grievance support", "Find support contacts and information for order, payment, delivery, privacy, and refund issues.", "Public"],
      ["/delivery", "Delivery policy", "Read service-area, delivery-fee, handoff, delay, and support information.", "Public"],
      ["/refunds", "Cancellation and refund policy", "See cancellation rules and how to request a refund review.", "Public"],
      ["/privacy", "Privacy policy", "Learn what account, delivery, order, location, and payment-status data is used for.", "Public"],
      ["/terms", "Terms of use", "Read the terms covering orders, food preparation, payments, delivery, and customer responsibilities.", "Public"]
    ]
  },
  {
    title: "Project guide",
    routes: [
      ["/flowchart", "Website flowchart", "This page: a visual overview and clickable index of the website routes.", "Public"]
    ]
  }
];

function Flow({ steps, label }) {
  return (
    <ol className={styles.flow} aria-label={label}>
      {steps.map((step, index) => (
        <li className={styles.flowStep} key={step.href}>
          <Link className={styles.flowCard} href={step.href}>
            <span className={styles.stepNumber}>STEP {index + 1}</span>
            <strong>{step.title}</strong>
            <span>{step.detail}</span>
            <code>{step.href}</code>
          </Link>
        </li>
      ))}
    </ol>
  );
}

export default function WebsiteFlowchartPage() {
  return (
    <main className={styles.page}>
      <div className={styles.container}>
        <header className={styles.header}>
          <p className={styles.eyebrow}>NIGHTERS · WEBSITE GUIDE</p>
          <h1>How the website works</h1>
          <p>
            Follow the customer order from menu to delivery, see how kitchen and rider
            operations connect, or open any page below.
          </p>
          <Link className={styles.homeLink} href="/">Open Nighters home</Link>
        </header>

        <section className={styles.section} aria-labelledby="customer-flow-title">
          <div className={styles.sectionHeading}>
            <span>01</span>
            <div>
              <h2 id="customer-flow-title">Customer order flow</h2>
              <p>Signing in is only needed when the account or checkout step asks for it.</p>
            </div>
          </div>
          <Flow steps={customerFlow} label="Customer order flow" />
          <div className={styles.branch}>
            <span>After sign-in</span>
            <Link href="/profile">Profile and saved addresses</Link>
            <Link href="/account">Order history</Link>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="operations-flow-title">
          <div className={styles.sectionHeading}>
            <span>02</span>
            <div>
              <h2 id="operations-flow-title">Order operations flow</h2>
              <p>The restaurant team prepares the food, while riders handle delivery.</p>
            </div>
          </div>
          <Flow steps={operationsFlow} label="Order operations flow" />
        </section>

        <section className={styles.section} aria-labelledby="page-index-title">
          <div className={styles.sectionHeading}>
            <span>03</span>
            <div>
              <h2 id="page-index-title">All website pages</h2>
              <p>Staff and account pages may require the matching sign-in or role access.</p>
            </div>
          </div>

          {pageGroups.map((group) => (
            <section className={styles.routeGroup} key={group.title} aria-label={group.title}>
              <h3>{group.title}</h3>
              <div className={styles.routeGrid}>
                {group.routes.map(([href, title, detail, access]) => (
                  <Link className={styles.routeCard} href={href} key={href}>
                    <span className={styles.routeCardTop}>
                      <code>{href}</code>
                      <small>{access}</small>
                    </span>
                    <strong>{title}</strong>
                    <span>{detail}</span>
                  </Link>
                ))}
              </div>
            </section>
          ))}
          <p className={styles.note}>
            This guide covers browser pages. Backend API routes run behind the scenes and are
            not separate website pages.
          </p>
        </section>

        <footer className={styles.footer}>
          <Link href="/">← Back to Nighters</Link>
          <span>Page map for the current Nighters app</span>
        </footer>
      </div>
    </main>
  );
}
