"use client";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** ⌘K / Ctrl+K focuses the capture bar from anywhere; "/" focuses search. (Esc is handled by each <dialog>.) */
export function Shortcuts() {
  const router = useRouter();
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const typing = target?.closest("input, textarea, select, [contenteditable='true']");
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        const capture = document.getElementById("capture-input");
        if (capture) capture.focus();
        else router.push("/app?capture=1");
      } else if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        const search = document.getElementById("search-input");
        if (search) search.focus();
        else router.push("/app/search");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);
  return null;
}
