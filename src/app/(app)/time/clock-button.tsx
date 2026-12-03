"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { cn } from "cn";
import { Field } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import type { ClockLocation } from "@/lib/validation/time";
import { clockIn, clockOut } from "./actions";

type Props = { open: boolean; jobs: { id: string; name: string }[]; defaultJobId: string };

const missing = (status: "denied" | "unavailable"): ClockLocation => ({ status, lat: null, lng: null, accuracy: null });

/** Where the phone is right now. Always answers: the clock never waits forever. */
function locate(): Promise<ClockLocation> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(missing("unavailable"));
    // The browser's own timeout does not run while its permission question is on screen.
    const giveUp = setTimeout(() => resolve(missing("unavailable")), 15_000);
    const answer = (location: ClockLocation) => {
      clearTimeout(giveUp);
      resolve(location);
    };
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => answer({ status: "ok", lat: coords.latitude, lng: coords.longitude, accuracy: coords.accuracy }),
      (error) => answer(missing(error.code === error.PERMISSION_DENIED ? "denied" : "unavailable")),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 0 },
    );
  });
}

/** One big button: clocks in when out, out when in. */
export function ClockButton({ open, jobs, defaultJobId }: Props) {
  const t = useTranslations("time");
  const [jobId, setJobId] = useState(defaultJobId);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<"denied" | "unavailable" | null>(null);
  const [pending, start] = useTransition();

  function tap() {
    setError(null);
    setWarning(null);
    if (!open && !jobId) return setError("jobRequired");
    start(async () => {
      setLocating(true);
      const location = await locate();
      setLocating(false);
      try {
        const result = open ? await clockOut(location) : await clockIn(jobId, location);
        if (!result.ok) setError(result.error);
        else if (location.status !== "ok") setWarning(location.status);
      } catch {
        // No signal on the site: say so instead of breaking the screen.
        setError("generic");
      }
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {!open && (
        <Field id="clock-job" label={t("job")}>
          <NativeSelect id="clock-job" value={jobId} onChange={(event) => setJobId(event.target.value)} className="h-14 text-lg md:text-lg">
            <option value="">{t("chooseJob")}</option>
            {jobs.map((job) => (
              <option key={job.id} value={job.id}>
                {job.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      )}
      <Button
        type="button"
        onClick={tap}
        disabled={pending}
        className={cn("h-32 w-full rounded-2xl text-3xl font-semibold", open && "bg-destructive text-white hover:bg-destructive/90")}
      >
        {pending ? t(locating ? "locating" : "saving") : t(open ? "clockOut" : "clockIn")}
      </Button>
      {error && (
        <p role="alert" className="text-destructive">
          {t(`errors.${error}`)}
        </p>
      )}
      {warning && (
        <p role="status" data-testid="no-location" className="rounded-lg border-2 border-amber-500 p-3 font-medium">
          {t(`savedWithoutLocation.${warning}`)}
        </p>
      )}
      <p className="text-sm text-muted-foreground">{t("locationHelp")}</p>
    </div>
  );
}
