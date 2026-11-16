"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { updateMonthlyMinuteLimitAction } from "@/app/actions/organization.actions";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="secondary" disabled={pending}>
      {pending ? "Saving…" : "Save limit"}
    </Button>
  );
}

export function MinuteLimitForm({ limitMinutes }: { limitMinutes: number }) {
  const [state, formAction] = useActionState(updateMonthlyMinuteLimitAction, undefined);

  return (
    <form action={formAction} className="flex flex-col gap-2 border-t border-border pt-4">
      <Label htmlFor="limitMinutes">Monthly minute limit (operator only)</Label>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Input
          id="limitMinutes"
          name="limitMinutes"
          type="number"
          min={0}
          step={1}
          defaultValue={limitMinutes}
          className="sm:max-w-40"
          required
        />
        <SubmitButton />
        {state?.message && (
          <p role="status" className={state.ok ? "text-sm text-success" : "text-sm text-danger"}>
            {state.message}
          </p>
        )}
      </div>
      <FieldError messages={state?.errors?.limitMinutes} />
    </form>
  );
}
