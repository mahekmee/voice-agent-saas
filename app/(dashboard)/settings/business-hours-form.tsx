"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { updateBusinessScheduleAction } from "@/app/actions/organization.actions";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field-error";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const DAYS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 7, label: "Sun" },
];

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant="secondary" disabled={pending}>
      {pending ? "Saving…" : "Save hours"}
    </Button>
  );
}

export function BusinessHoursForm({
  timezone,
  start,
  end,
  businessDays,
  timeZoneOptions,
  canEdit,
}: {
  timezone: string;
  start: string;
  end: string;
  businessDays: number[];
  timeZoneOptions: string[];
  canEdit: boolean;
}) {
  const [state, formAction] = useActionState(updateBusinessScheduleAction, undefined);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <fieldset disabled={!canEdit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <Label htmlFor="timezone">Time zone</Label>
          <Input
            id="timezone"
            name="timezone"
            defaultValue={timezone}
            list="timezone-options"
            autoComplete="off"
            required
          />
          <datalist id="timezone-options">
            {timeZoneOptions.map((zone) => (
              <option key={zone} value={zone} />
            ))}
          </datalist>
          <FieldError messages={state?.errors?.timezone} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="businessHoursStart">Opens</Label>
            <Input id="businessHoursStart" name="businessHoursStart" type="time" defaultValue={start} required />
            <FieldError messages={state?.errors?.businessHoursStart} />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="businessHoursEnd">Closes</Label>
            <Input id="businessHoursEnd" name="businessHoursEnd" type="time" defaultValue={end} required />
            <FieldError messages={state?.errors?.businessHoursEnd} />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium text-foreground">Open on</span>
          <div className="flex flex-wrap gap-2">
            {DAYS.map((day) => (
              <label
                key={day.value}
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3 py-1 text-sm text-foreground"
              >
                <input
                  type="checkbox"
                  name="businessDays"
                  value={day.value}
                  defaultChecked={businessDays.includes(day.value)}
                />
                {day.label}
              </label>
            ))}
          </div>
          <FieldError messages={state?.errors?.businessDays} />
        </div>
      </fieldset>
      {canEdit ? (
        <div className="flex items-center gap-3">
          <SubmitButton />
          {state?.message && (
            <p role="status" className={state.ok ? "text-sm text-success" : "text-sm text-danger"}>
              {state.message}
            </p>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted">An owner or admin can change business hours.</p>
      )}
    </form>
  );
}
