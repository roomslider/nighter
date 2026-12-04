import "./globals.css";
import "leaflet/dist/leaflet.css";
import { AppProviders } from "./app-providers";
import PageTracker from "./page-tracker";

export const metadata = {
  title: "Nighters",
  description: "Late-night food, cakes, and treats.",
  manifest: "/manifest.webmanifest"
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body><AppProviders><PageTracker />{children}</AppProviders></body>
    </html>
  );
}
