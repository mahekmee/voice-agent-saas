"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { provisionWorkspaceAction } from "@/app/actions/organization.actions";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending}>
      {pending ? "Creating…" : "Create client workspace"}
    </Button>
  );
}

export function ProvisionWorkspaceForm({ timeZoneOptions }: { timeZoneOptions: string[] }) {
  const [state, formAction] = useActionState(provisionWorkspaceAction, undefined);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor="provision-name">Client business name</Label>
          <Input id="provision-name" name="name" placeholder="Rivera Plumbing" required />
          <FieldError messages={state?.errors?.name} />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="provision-timezone">Client time zone</Label>
          <Input
            id="provision-timezone"
            name="timezone"
            list="provision-timezone-options"
            defaultValue="America/New_York"
            autoComplete="off"
            required
          />
          <datalist id="provision-timezone-options">
            {timeZoneOptions.map((zone) => (
              <option key={zone} value={zone} />
            ))}
          </datalist>
          <FieldError messages={state?.errors?.timezone} />
        </div>
      </div>
      <div className="flex items-center gap-3">
        <SubmitButton />
        {state?.message && <p role="alert" className="text-sm text-danger">{state.message}</p>}
      </div>
    </form>
  );
}
