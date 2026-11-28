"use client";
import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { saveThemeAction } from "@/actions/account";
import { cn } from "@/lib/cn";

export type ThemePref = "SYSTEM" | "LIGHT" | "DARK";

const COOKIE = "fr-theme";

function apply(pref: ThemePref) {
  const dark = pref === "DARK" || (pref === "SYSTEM" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.cookie = `${COOKIE}=${pref.toLowerCase()}; path=/; max-age=31536000; samesite=lax`;
}

export function setThemePreference(pref: ThemePref) {
  apply(pref);
  void saveThemeAction(pref);
}

/** Keeps this device in sync with the theme stored on the account, and follows the OS when set to System. */
export function ThemeSync({ theme }: { theme: ThemePref }) {
  useEffect(() => {
    apply(theme);
    if (theme !== "SYSTEM") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => apply("SYSTEM");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [theme]);
  return null;
}

export function ThemeToggle({ className }: { className?: string }) {
  const [dark, setDark] = useState<boolean | null>(null);
  useEffect(() => {
    const sync = () => setDark(document.documentElement.classList.contains("dark"));
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  return (
    <button
      type="button"
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      className={cn("btn btn-outline btn-icon min-h-9 size-10 rounded-[10px]", className)}
      onClick={() => setThemePreference(document.documentElement.classList.contains("dark") ? "LIGHT" : "DARK")}
    >
      <Moon size={16} aria-hidden="true" className="dark:hidden" />
      <Sun size={16} aria-hidden="true" className="hidden dark:block" />
    </button>
  );
}
