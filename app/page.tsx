import type { Metadata } from "next";
import { site } from "../lib/site";

const title = "YouTube to MP3 & MP4 Downloader | Sonora";
const description =
  "Paste a YouTube link to download MP3 audio or MP4 video with Sonora. Save songs to your private library and organize them into playlists.";
const image = {
  url: "/share.png",
  width: 1200,
  height: 630,
  alt: "Sonora — YouTube to MP3 and MP4",
};

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: site },
  openGraph: {
    type: "website",
    siteName: "Sonora",
    url: site,
    title,
    description,
    images: [image],
  },
  twitter: { card: "summary_large_image", title, description, images: [image] },
};

const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", name: "Sonora", url: site },
    {
      "@type": "WebApplication",
      name: "Sonora",
      url: site,
      description,
      applicationCategory: "MultimediaApplication",
      operatingSystem: "Any",
      image: new URL(image.url, site).href,
    },
  ],
};

export default function Page() {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(structuredData).replace(/</g, "\\u003c"),
      }}
    />
  );
}
