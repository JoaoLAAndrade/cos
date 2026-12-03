import type { MetadataRoute } from "next";

// The install name is a brand, so it is the same in both languages.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "C.O.S",
    short_name: "C.O.S",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#171717",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
