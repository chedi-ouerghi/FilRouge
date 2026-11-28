import { ImageResponse } from "next/og";

export const alt = "FilRouge — Note it once. Recall it when it matters.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Social card: the brand mark and promise on Ink, with the red thread running across.
export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 80, background: "#0B0F17", color: "#F9FAFB" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <svg width="72" height="72" viewBox="0 0 40 40">
            <rect width="40" height="40" rx="11" fill="#111827" stroke="#1F2937" />
            <path d="M7 29c6 0 8-5 11-9s9-6 8.5-1-7.5 5-6.5-1 7-9 13-9" fill="none" stroke="#E5684C" strokeWidth="2.6" strokeLinecap="round" />
            <circle cx="33" cy="9" r="2.4" fill="#FFFFFF" />
          </svg>
          <div style={{ display: "flex", fontSize: 44, fontWeight: 600, letterSpacing: -1.5 }}>
            Fil<span style={{ color: "#E5684C" }}>Rouge</span>
          </div>
        </div>
        <svg width="1040" height="90" viewBox="0 0 1040 90" style={{ position: "absolute", left: 80, top: 250 }}>
          <path d="M0 70 C 220 70, 300 10, 520 30 S 840 80, 1040 20" fill="none" stroke="#C8462B" strokeWidth="5" strokeLinecap="round" />
        </svg>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: 76, fontWeight: 600, letterSpacing: -3, lineHeight: 1.02 }}>Note it once.</div>
          <div style={{ fontSize: 76, fontWeight: 600, letterSpacing: -3, lineHeight: 1.02, color: "#E5684C" }}>Recall it when it matters.</div>
          <div style={{ fontSize: 28, color: "#9CA3AF", marginTop: 12 }}>Warranties, remedies, spare parts, gift ideas — one sentence, back on time.</div>
        </div>
      </div>
    ),
    size,
  );
}
