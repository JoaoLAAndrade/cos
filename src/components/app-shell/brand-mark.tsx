import { ChevronsUp } from "lucide-react";

/** The app's mark: something rising above the surface. */
export function BrandMark() {
  return (
    <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand text-brand-foreground">
      <ChevronsUp className="size-6" strokeWidth={2.5} />
    </span>
  );
}
