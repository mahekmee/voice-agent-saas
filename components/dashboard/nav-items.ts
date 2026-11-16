export const NAV_ITEMS = [
  { href: "/dashboard", label: "Overview" },
  { href: "/agents", label: "Agents" },
  { href: "/campaigns", label: "Campaigns" },
  { href: "/phone-numbers", label: "Phone Numbers" },
  { href: "/calls", label: "Calls" },
  { href: "/analytics", label: "Analytics" },
  { href: "/settings", label: "Settings" },
] as const;

/** Nav items visible in this deployment (campaigns hide while flagged off). */
export function visibleNavItems(showCampaigns: boolean) {
  return NAV_ITEMS.filter((item) => showCampaigns || item.href !== "/campaigns");
}
