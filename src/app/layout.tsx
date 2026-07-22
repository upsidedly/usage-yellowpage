import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { SITE_URL, withBasePath } from "@/lib/site";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "AI Usage Yellowpage — Python API and task reference",
    template: "%s — AI Usage Yellowpage",
  },
  description:
    "Search versioned Python APIs and copy tested usage recipes across PyTorch, Transformers, pandas, NumPy, SciPy, and related libraries.",
  applicationName: "AI Usage Yellowpage",
  alternates: { canonical: "/" },
  category: "developer tools",
  keywords: [
    "Python API reference",
    "Python documentation",
    "pandas",
    "NumPy",
    "PyTorch",
    "scikit-learn",
    "Transformers",
    "Hugging Face",
    "Tokenizers",
    "SciPy",
  ],
  openGraph: {
    title: "AI Usage Yellowpage — Python API and task reference",
    description:
      "Search functions, classes, methods, signatures, upstream documentation, and tested task recipes.",
    siteName: "AI Usage Yellowpage",
    type: "website",
    url: "/",
  },
  twitter: {
    card: "summary_large_image",
    title: "AI Usage Yellowpage — Python API and task reference",
    description:
      "Search versioned Python APIs and open tested, copyable usage recipes.",
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#111111" },
  ],
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <link
          rel="search"
          type="application/opensearchdescription+xml"
          href={withBasePath("/opensearch.xml")}
          title="Usage Yellowpage"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
