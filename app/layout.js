import "./globals.css";
import "leaflet/dist/leaflet.css";
import { AppProviders } from "./app-providers";
import AppNavigation from "./app-navigation";
import PageTracker from "./page-tracker";
import NativePushRegistration from "./native-push-registration";
import CustomerActivityTracker from "./customer-activity-tracker";
import { getSiteUrl } from "../lib/site-url.js";

export const metadata = {
  metadataBase: getSiteUrl(),
  title: {
    default: "Nighters | Late-Night Food Delivery in Indore",
    template: "%s | Nighters"
  },
  description: "Order late-night food, cakes, and treats in Indore. Nighters connects customers with a partner restaurant and coordinates payment, refunds, and delivery.",
  applicationName: "Nighters",
  keywords: ["food delivery Indore", "late-night food Indore", "cakes in Indore", "Nighters"],
  alternates: { canonical: "/" },
  icons: {
    icon: [{ url: "/Gemini_Generated_Image_ro5v2rro5v2rro5v.jpeg", sizes: "1024x1024", type: "image/jpeg" }],
    apple: [{ url: "/Gemini_Generated_Image_ro5v2rro5v2rro5v.jpeg", sizes: "1024x1024", type: "image/jpeg" }]
  },
  openGraph: {
    type: "website",
    siteName: "Nighters",
    title: "Nighters | Late-Night Food Delivery in Indore",
    description: "Order late-night food, cakes, and treats in Indore through Nighters.",
    images: [{ url: "/Gemini_Generated_Image_ro5v2rro5v2rro5v.jpeg", width: 1024, height: 1024, alt: "Nighters logo" }],
    url: "/",
    locale: "en_IN"
  },
  twitter: {
    card: "summary",
    title: "Nighters | Late-Night Food Delivery in Indore",
    description: "Order late-night food, cakes, and treats in Indore through Nighters.",
    images: ["/Gemini_Generated_Image_ro5v2rro5v2rro5v.jpeg"]
  },
  robots: { index: true, follow: true },
  manifest: "/manifest.webmanifest"
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body><AppProviders><PageTracker /><NativePushRegistration /><CustomerActivityTracker />{children}<AppNavigation /></AppProviders></body>
    </html>
  );
}
