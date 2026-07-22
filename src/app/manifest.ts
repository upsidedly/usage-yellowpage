import type { MetadataRoute } from "next";
import { withBasePath } from "@/lib/site";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  const icon192 = {
    src: withBasePath("/icon-192.png"),
    sizes: "192x192",
    type: "image/png",
  };

  return {
    name: "AI Usage Yellowpage",
    short_name: "Yellowpage",
    description:
      "Search versioned Python API documentation and tested usage recipes.",
    categories: ["education", "productivity", "utilities"],
    lang: "en",
    id: withBasePath("/"),
    start_url: withBasePath("/"),
    scope: withBasePath("/"),
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      icon192,
      {
        src: withBasePath("/icon-512.png"),
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: withBasePath("/icon-512.png"),
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
      { src: withBasePath("/icon.svg"), sizes: "any", type: "image/svg+xml" },
    ],
    shortcuts: [
      {
        name: "Search Python references",
        short_name: "Search",
        description: "Open API and task search.",
        url: withBasePath("/?q="),
        icons: [icon192],
      },
      {
        name: "Find head methods",
        short_name: "Find head",
        description: "Search for APIs named head.",
        url: withBasePath("/?q=head"),
        icons: [icon192],
      },
    ],
  };
}
