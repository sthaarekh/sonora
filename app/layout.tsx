import "./style.css";
import "@fontsource-variable/inter";
import { site } from "../lib/site";
import Shell from "./shell";
export const metadata = {
  metadataBase: new URL(site),
  title: "Sonora",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.png", apple: "/apple.png" },
  appleWebApp: { capable: true, title: "Sonora" },
};
export const viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f5f5f7" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};
export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Shell />
        {children}
      </body>
    </html>
  );
}
