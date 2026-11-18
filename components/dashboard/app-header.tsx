"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { logoutAction } from "@/app/actions/auth.actions";
import { Logo } from "@/components/brand/logo";
import { MobileNav } from "@/components/dashboard/mobile-nav";
import { visibleNavItems } from "@/components/dashboard/nav-items";
import { WorkspaceSwitcher } from "@/components/dashboard/workspace-switcher";
import { ThemeToggle } from "@/components/theme/theme-toggle";
import { BRAND } from "@/lib/brand";
import { cn } from "@/lib/cn";
import type { OrganizationMembership } from "@/server/services/organization.service";

/**
 * Top navigation for the dashboard: brand and workspace on the left, the
 * sections in the middle (large screens), account controls on the right.
 * Below the `lg` breakpoint the sections move into the slide-out menu.
 */
export function AppHeader({
  userEmail,
  userName,
  organizations,
  activeOrganizationId,
  showCampaigns = false,
}: {
  userEmail: string;
  userName: string;
  organizations: OrganizationMembership[];
  activeOrganizationId: string;
  showCampaigns?: boolean;
}) {
  const pathname = usePathname();
  const initials = userName
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-surface/90 backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1240px] items-center gap-3 px-4 py-3 sm:px-6 lg:gap-6">
        <MobileNav showCampaigns={showCampaigns} />
        <Link href="/dashboard" aria-label={`${BRAND.name} home`} className="shrink-0 rounded-lg">
          <Logo />
        </Link>
        <div className="hidden min-w-0 rounded-full border border-border px-3 py-1 sm:block">
          <WorkspaceSwitcher organizations={organizations} activeOrganizationId={activeOrganizationId} />
        </div>

        <nav aria-label="Dashboard" className="hidden flex-1 items-center gap-1 lg:flex">
          {visibleNavItems(showCampaigns).map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "rounded-full px-3.5 py-2 text-sm transition-colors",
                  active
                    ? "bg-accent-soft font-semibold text-accent-ink"
                    : "text-muted hover:bg-foreground/[0.05] hover:text-foreground",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex shrink-0 items-center gap-2 lg:ml-0">
          <ThemeToggle />
          <details className="relative">
            <summary
              aria-label="Account menu"
              className="flex h-9 w-9 cursor-pointer list-none items-center justify-center rounded-full bg-foreground text-xs font-semibold text-background [&::-webkit-details-marker]:hidden"
            >
              {initials || "?"}
            </summary>
            <div className="absolute right-0 mt-2 w-56 rounded-xl border border-border bg-surface p-3 shadow-lg">
              <p className="truncate text-sm font-medium text-foreground">{userName}</p>
              <p className="truncate text-xs text-muted">{userEmail}</p>
              <form action={logoutAction} className="mt-3">
                <button
                  type="submit"
                  className="w-full rounded-lg border border-border px-3 py-2 text-left text-sm text-foreground hover:bg-foreground/[0.05]"
                >
                  Sign out
                </button>
              </form>
            </div>
          </details>
        </div>
      </div>
    </header>
  );
}
