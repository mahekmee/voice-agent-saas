export const NAV_ITEMS = [
  { href: "/dashboard", label: "Today" },
  { href: "/calls", label: "Calls" },
  { href: "/agents", label: "Your agent" },
  { href: "/campaigns", label: "Campaigns" },
  { href: "/phone-numbers", label: "Phone numbers" },
  { href: "/analytics", label: "Analytics" },
  { href: "/settings", label: "Settings" },
] as const;

/** Nav items visible in this deployment (campaigns hide while flagged off). */
export function visibleNavItems(showCampaigns: boolean) {
  return NAV_ITEMS.filter((item) => showCampaigns || item.href !== "/campaigns");
}
