import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isOutboundCampaignsEnabled } from "@/lib/features";

/**
 * Outbound campaigns are switched off until do-not-call / opt-out handling
 * and local calling windows exist (lib/features.ts). The services refuse
 * every campaign mutation while the flag is off; this layout just keeps
 * the pages from offering controls that would only return an error.
 */
export default function CampaignsLayout({ children }: { children: React.ReactNode }) {
  if (isOutboundCampaignsEnabled()) {
    return children;
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold text-foreground">Campaigns</h1>
        <p className="text-sm text-muted">Outbound calling to your own contact lists.</p>
      </div>
      <Card className="items-center text-center">
        <CardHeader>
          <CardTitle>Coming soon</CardTitle>
          <CardDescription>
            Outbound campaigns will open once opt-out handling and local
            calling-hour limits are in place. Inbound calls are fully available.
          </CardDescription>
        </CardHeader>
      </Card>
    </div>
  );
}
