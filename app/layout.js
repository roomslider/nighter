import "./globals.css";
import "leaflet/dist/leaflet.css";
import { AppProviders } from "./app-providers";

export const metadata = {
  title: "Nighters",
  description: "Late-night food, cakes, and treats.",
  manifest: "/manifest.webmanifest"
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body><AppProviders>{children}</AppProviders></body>
    </html>
  );
}
