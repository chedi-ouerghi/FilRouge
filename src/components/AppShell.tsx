"use client";
import { Archive, ArrowUpRight, Building2, ClipboardList, LayoutGrid, Menu, Radar, ScrollText, Search, User, Wrench, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { DOT } from "@/components/Badge";
import { ImportButton } from "@/components/ImportButton";
import { Logo, LogoMark } from "@/components/Logo";
import { ThemeToggle } from "@/components/Theme";
import { PILLAR_LIST, type CategoryKey } from "@/lib/categories";
import { cn } from "@/lib/cn";

export type ShellProps = {
  user: { name: string; twoFactorEnabled: boolean };
  counts: { radar: number } & Record<CategoryKey, number>;
  /** The space the user is working in: personal vault or a team organization. */
  org: { name: string; personal: boolean; canAudit: boolean; pillars: CategoryKey[] };
};

function NavItem({
  href,
  label,
  icon,
  count,
  badge,
  compact,
  onNavigate,
}: {
  href: string;
  label: string;
  icon: ReactNode;
  count?: number;
  badge?: boolean;
  compact: boolean;
  onNavigate?: () => void;
}) {
  const path = usePathname();
  const active = href === "/app" ? path === "/app" : path.startsWith(href);
  return (
    <Link
      href={href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-11 items-center gap-2.5 rounded-[10px] px-2.5 text-sm transition-colors",
        compact && "justify-center xl:justify-start",
        active ? "bg-subtle font-semibold" : "hover:bg-subtle",
      )}
    >
      {icon}
      <span className={cn(compact && "sr-only xl:not-sr-only")}>{label}</span>
      {count !== undefined && (
        <span
          className={cn(
            "ml-auto font-mono text-[11px]",
            compact && "hidden xl:inline",
            badge && count > 0 ? "rounded-md bg-accent px-1.5 py-px text-accent-ink" : "text-muted",
          )}
        >
          {count}
        </span>
      )}
    </Link>
  );
}

function NavContent({ user, counts, org, compact, onNavigate }: ShellProps & { compact: boolean; onNavigate?: () => void }) {
  const hide = compact ? "hidden xl:flex" : "flex";
  return (
    <>
      <Link
        href="/app/org"
        onClick={onNavigate}
        aria-label={compact ? `Space: ${org.name}` : undefined}
        className={cn("flex min-h-11 items-center gap-2.5 rounded-[10px] border border-line px-2.5 text-sm hover:bg-subtle", compact && "justify-center xl:justify-start")}
      >
        <Building2 size={16} className="text-muted" aria-hidden="true" />
        <span className={cn("min-w-0 flex-col", hide)}>
          <span className="truncate font-semibold">{org.name}</span>
          <span className="text-[11px] text-muted">{org.personal ? "Personal space · switch" : "Organization · switch"}</span>
        </span>
      </Link>
      {!org.personal && (
        <nav aria-label="Registry" className="flex flex-col gap-0.5">
          <NavItem href="/app/assets" label="Equipment" icon={<Wrench size={16} className="text-accent" aria-hidden="true" />} compact={compact} onNavigate={onNavigate} />
          <NavItem href="/app/requests" label="Requests" icon={<ClipboardList size={16} className="text-muted" aria-hidden="true" />} compact={compact} onNavigate={onNavigate} />
          {org.canAudit && <NavItem href="/app/audit" label="Audit trail" icon={<ScrollText size={16} className="text-muted" aria-hidden="true" />} compact={compact} onNavigate={onNavigate} />}
        </nav>
      )}
      <nav aria-label="Main" className="flex flex-col gap-0.5">
        <NavItem
          href="/app"
          label="Radar"
          icon={<Radar size={16} className="text-accent" aria-hidden="true" />}
          count={counts.radar}
          badge
          compact={compact}
          onNavigate={onNavigate}
        />
        {PILLAR_LIST.filter((p) => org.pillars.includes(p.key)).map((p) => (
          <NavItem
            key={p.key}
            href={`/app/${p.slug}`}
            label={p.label}
            icon={<span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-[3px]", DOT[p.key])} />}
            count={counts[p.key]}
            compact={compact}
            onNavigate={onNavigate}
          />
        ))}
      </nav>
      <nav aria-label="Tools" className="flex flex-col gap-0.5 border-t border-line pt-3.5">
        <NavItem href="/app/handover" label="Handover" icon={<ArrowUpRight size={16} className="text-muted" aria-hidden="true" />} compact={compact} onNavigate={onNavigate} />
        <NavItem href="/app/archive" label="Archive" icon={<Archive size={16} className="text-muted" aria-hidden="true" />} compact={compact} onNavigate={onNavigate} />
      </nav>
      <div className="mt-auto flex flex-col gap-2.5">
        <div className={cn("gap-1.5", compact ? "flex flex-col items-center xl:flex-row" : "flex")}>
          <a href="/api/export" download className={cn("btn btn-outline min-h-9 flex-1 rounded-[10px] px-2 text-[13px]", hide)}>
            Export
          </a>
          <ImportButton className={cn("min-h-9 flex-1 rounded-[10px] px-2 text-[13px]", hide)} />
          <ThemeToggle />
        </div>
        <Link
          href="/app/settings"
          onClick={onNavigate}
          aria-label={compact ? `Account settings for ${user.name}` : undefined}
          className={cn("flex items-center gap-2.5 rounded-xl border border-line p-2 hover:bg-subtle", compact && "justify-center xl:justify-start")}
        >
          <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-ink text-[13px] font-semibold text-bg">
            {user.name.trim().charAt(0).toUpperCase() || "?"}
          </span>
          <span className={cn("min-w-0 flex-col", hide)}>
            <span className="truncate text-[13px] font-semibold">{user.name}</span>
            {user.twoFactorEnabled ? (
              <span className="text-[11px] text-good">● 2FA on · synced</span>
            ) : (
              <span className="text-[11px] text-muted">2FA off · turn it on</span>
            )}
          </span>
        </Link>
      </div>
    </>
  );
}

/** Desktop: full sidebar from 1280px, a 72px icon rail between 768 and 1280px. */
export function Sidebar(props: ShellProps) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-[72px] shrink-0 flex-col gap-5.5 overflow-y-auto border-r border-line bg-card px-3 py-5 md:flex xl:w-[260px] xl:px-3.5">
      <Link href="/app" aria-label="FilRouge Radar" className="flex justify-center px-2 xl:justify-start">
        <LogoMark size={28} className="xl:hidden" />
        <Logo size={28} textClass="text-lg" className="hidden xl:inline-flex" />
      </Link>
      <NavContent {...props} compact />
    </aside>
  );
}

export function MobileChrome(props: ShellProps) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const path = usePathname();
  const pillarActive = PILLAR_LIST.some((p) => path.startsWith(`/app/${p.slug}`));

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const tabs = [
    { href: "/app", label: "Radar", icon: Radar, active: path === "/app" },
    { href: "/app/things", label: "Pillars", icon: LayoutGrid, active: pillarActive },
    { href: "/app/handover", label: "Handover", icon: ArrowUpRight, active: path.startsWith("/app/handover") },
    { href: "/app/settings", label: "Account", icon: User, active: path.startsWith("/app/settings") },
  ];

  return (
    <>
      <header className="sticky top-0 z-30 flex items-center justify-between bg-bg/95 px-5 pt-5 pb-3 backdrop-blur md:hidden">
        <button type="button" aria-label="Open menu" className="btn btn-outline btn-icon" onClick={() => setOpen(true)}>
          <Menu size={18} aria-hidden="true" />
        </button>
        <Link href="/app" aria-label="FilRouge Radar">
          <Logo size={26} textClass="text-[17px]" />
        </Link>
        <Link href="/app/search" aria-label="Search" className="btn btn-outline btn-icon">
          <Search size={18} aria-hidden="true" />
        </Link>
      </header>

      <dialog ref={dialog} className="drawer-left md:hidden" aria-label="Menu" onClose={() => setOpen(false)}>
        <div className="flex h-full flex-col gap-5 p-4">
          <div className="flex items-center justify-between">
            <Logo size={26} textClass="text-[17px]" />
            <button type="button" aria-label="Close menu" className="btn btn-ghost btn-icon" onClick={() => setOpen(false)}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <NavContent {...props} compact={false} onNavigate={() => setOpen(false)} />
        </div>
      </dialog>

      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-card px-2 pt-2 pb-[max(env(safe-area-inset-bottom),16px)] md:hidden"
      >
        {tabs.map(({ href, label, icon: Icon, active }) => (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn("flex min-h-12 flex-col items-center justify-center gap-1 text-[11px]", active ? "font-semibold text-accent" : "text-muted")}
          >
            <Icon size={20} aria-hidden="true" />
            {label}
          </Link>
        ))}
      </nav>
    </>
  );
}
