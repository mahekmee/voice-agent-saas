import { redirect } from "next/navigation";
import { AppHeader } from "@/components/dashboard/app-header";
import { BottomTabs } from "@/components/dashboard/bottom-tabs";
import { isOutboundCampaignsEnabled } from "@/lib/features";
import {
  getActiveOrganizationId,
  getCurrentUserOrganizations,
  requireCurrentUser,
} from "@/server/auth/current-user";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireCurrentUser();
  const organizationId = await getActiveOrganizationId();

  if (!organizationId) {
    redirect("/login");
  }

  const organizations = await getCurrentUserOrganizations(user.id);
  const activeOrganization = organizations.find(
    (org) => org.organizationId === organizationId,
  );

  // The session points at an org the user is no longer a member of
  // (removed, or a stale cookie) — bounce to login rather than render
  // a dashboard with no valid tenant context.
  if (!activeOrganization) {
    redirect("/login");
  }

  return (
    <div className="flex min-h-screen flex-col">
      <AppHeader
        userEmail={user.email}
        userName={user.name}
        organizations={organizations}
        activeOrganizationId={organizationId}
        showCampaigns={isOutboundCampaignsEnabled()}
      />
      <main className="mx-auto w-full max-w-[1240px] flex-1 animate-fade-in px-4 pb-28 pt-6 sm:px-6 sm:pt-8 md:pb-12">
        {children}
      </main>
      <BottomTabs />
    </div>
  );
}
