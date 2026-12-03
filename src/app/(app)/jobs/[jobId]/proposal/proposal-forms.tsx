"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { SettingsForm } from "@/components/settings-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { generateProposal, revokeProposal } from "./actions";

/** The new link is shown here and nowhere else, because it cannot be read back. */
export function GenerateForm({ estimateId, again }: { estimateId: string; again: boolean }) {
  const t = useTranslations("proposals");
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);

  return (
    <div className="flex flex-col gap-3">
      <SettingsForm
        action={async () => {
          setCopied(false);
          const result = await generateProposal(estimateId);
          if (result.ok) setUrl(result.url ?? "");
          return result;
        }}
        errors="proposals.errors"
        className="flex flex-col items-start gap-2"
      >
        {(pending) => (
          <Button type="submit" disabled={pending} className="h-10">
            {t(again ? "newLink" : "generate")}
          </Button>
        )}
      </SettingsForm>
      {url && (
        <div className="flex flex-col gap-2 rounded-lg border p-3">
          <p className="text-sm font-medium">{t("linkReady")}</p>
          <Input readOnly value={url} aria-label={t("link")} onFocus={(event) => event.target.select()} />
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={async () => {
                // Not available outside https; the address above can be selected by hand.
                if (!navigator.clipboard) return;
                await navigator.clipboard.writeText(url);
                setCopied(true);
              }}
            >
              {t("copy")}
            </Button>
            {copied && <span role="status" className="text-sm">{t("copied")}</span>}
          </div>
          <p className="text-sm text-muted-foreground">{t("linkHelp")}</p>
        </div>
      )}
    </div>
  );
}

export function RevokeForm({ id }: { id: string }) {
  const t = useTranslations("proposals");
  return (
    <SettingsForm action={() => revokeProposal(id)} errors="proposals.errors" className="flex flex-col items-start gap-2">
      {(pending) => (
        <Button type="submit" variant="destructive" size="sm" disabled={pending}>
          {t("revoke")}
        </Button>
      )}
    </SettingsForm>
  );
}
