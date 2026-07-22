import { ImageResponse } from "next/og";

export const dynamic = "force-static";

export const alt = "AI Usage Yellowpage — fast, version-pinned Python AI API reference";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "64px",
        color: "#171714",
        background: "#fff",
        border: "16px solid #171714",
        fontFamily: "sans-serif",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 28 }}>
        <span style={{ fontWeight: 700 }}>AI Usage Yellowpage</span>
        <span>Version-pinned Python APIs</span>
      </div>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <span style={{ maxWidth: 920, fontSize: 76, fontWeight: 700, lineHeight: 1.02, letterSpacing: "-4px" }}>
          One lookup for the Python AI stack.
        </span>
        <span style={{ marginTop: 34, fontSize: 30 }}>
          Functions · classes · methods · overloads · upstream sources
        </span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 18, fontSize: 26 }}>
        <span style={{ background: "#f5ce22", padding: "8px 12px" }}>head</span>
        <span>→</span>
        <span style={{ fontFamily: "monospace" }}>pandas.DataFrame.head</span>
      </div>
    </div>,
    size,
  );
}
