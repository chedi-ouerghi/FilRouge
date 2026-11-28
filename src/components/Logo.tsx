import { cn } from "@/lib/cn";

type Variant = "auto" | "light" | "dark" | "accent";

const RECT: Record<Variant, string> = {
  auto: "fill-[#0B0F17] dark:fill-[#111827] dark:stroke-[#1F2937]",
  light: "fill-[#0B0F17]",
  dark: "fill-[#111827] stroke-[#1F2937]",
  accent: "fill-[#C8462B]",
};
const THREAD: Record<Variant, string> = {
  auto: "stroke-accent",
  light: "stroke-[#C8462B]",
  dark: "stroke-[#E5684C]",
  accent: "stroke-white",
};

/** The mark: one continuous red thread tying a knot; the white dot is the moment of recall. */
export function LogoMark({ size = 32, variant = "auto", className }: { size?: number; variant?: Variant; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" className={cn("shrink-0", className)}>
      <rect width="40" height="40" rx="11" className={RECT[variant]} />
      <path
        d="M7 29c6 0 8-5 11-9s9-6 8.5-1-7.5 5-6.5-1 7-9 13-9"
        fill="none"
        strokeWidth="2.6"
        strokeLinecap="round"
        className={THREAD[variant]}
      />
      <circle cx="33" cy="9" r="2.4" className={variant === "accent" ? "fill-[#0B0F17]" : "fill-white"} />
    </svg>
  );
}

export function Wordmark({ className, accent = "text-accent" }: { className?: string; accent?: string }) {
  return (
    <span className={cn("font-semibold tracking-[-0.03em]", className)}>
      Fil<span className={accent}>Rouge</span>
    </span>
  );
}

export function Logo({
  size = 32,
  variant = "auto",
  className,
  textClass = "text-xl",
  accent,
}: {
  size?: number;
  variant?: Variant;
  className?: string;
  textClass?: string;
  accent?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark size={size} variant={variant} />
      <Wordmark className={textClass} accent={accent} />
    </span>
  );
}
