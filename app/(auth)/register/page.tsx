import type { Metadata } from "next";
import Link from "next/link";
import { AuthShell } from "@/components/auth/auth-shell";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { isPublicSignupEnabled } from "@/server/platform";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = {
  title: "Create your workspace",
};

export default function RegisterPage() {
  if (isPublicSignupEnabled()) {
    return (
      <AuthShell>
        <Card>
          <CardHeader>
            <CardTitle>Create your workspace</CardTitle>
            <CardDescription>
              Set up the account that will own your voice agents.
            </CardDescription>
          </CardHeader>
          <RegisterForm />
        </Card>
      </AuthShell>
    );
  }

  // Early access: workspaces are set up by the SageLine team, and
  // clients join through an invitation link. Platform operators can
  // still create their own account here (enforced server-side).
  return (
    <AuthShell>
      <Card>
        <CardHeader>
          <CardTitle>SageLine is invite-only right now</CardTitle>
          <CardDescription>
            We set up each business&apos;s phone agent with them during early
            access. Request a demo and we&apos;ll get your workspace ready, or
            open the invitation link we emailed you.
          </CardDescription>
        </CardHeader>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Link
            href="/#request-demo"
            className="inline-flex items-center justify-center rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-foreground transition-colors hover:bg-accent/90"
          >
            Request a demo
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center justify-center rounded-md border border-border px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-foreground/[0.05]"
          >
            Sign in
          </Link>
        </div>
        <details className="mt-6 border-t border-border pt-4">
          <summary className="cursor-pointer text-sm text-muted">
            SageLine team member? Create your operator account
          </summary>
          <div className="mt-4">
            <RegisterForm />
          </div>
        </details>
      </Card>
    </AuthShell>
  );
}
