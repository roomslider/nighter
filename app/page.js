import NightersHome from "./home";
import { getSiteUrl } from "../lib/site-url.js";

export const metadata = {
  title: "Late-Night Food Delivery in Indore",
  description: "Discover late-night food, cakes, and treats in Indore. Order from Nighters' partner restaurant with delivery by Nighters riders."
};

export default function HomePage() {
  const structuredData = {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Nighters",
    url: getSiteUrl().toString(),
    description: "Online ordering connecting customers in Indore with a partner restaurant.",
    inLanguage: "en-IN",
    publisher: {
      "@type": "Organization",
      name: "Nighters",
      email: "hariomchoudhary0007@gmail.com",
      telephone: "+919131181848",
      areaServed: { "@type": "City", name: "Indore" }
    }
  };
  const structuredDataJson = JSON.stringify(structuredData).replace(/</g, "\\u003c");

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structuredDataJson }} />
      <NightersHome />
    </>
  );
}
