"use client";

import { useRef, useState, useTransition } from "react";
import SignatureCanvas from "react-signature-canvas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type en from "../../../../messages/en.json";
import { useResizingPad } from "../../p/[token]/sign-form";
import { signPortalWaiver } from "./actions";

type Texts = (typeof en.documents)["portal"]["waiver"];
type PadTexts = Pick<(typeof en.documents)["public"], "signature" | "clear" | "sending">;

type Props = { token: string; waiverId: string; version: string; signerAddress: string; texts: Texts; padTexts: PadTexts };

/** Texts arrive as props: the portal speaks the language of its link, not the visitor's cookie. */
export function WaiverSignForm({ token, waiverId, version, signerAddress, texts, padTexts }: Props) {
  const pad = useRef<SignatureCanvas>(null);
  const [name, setName] = useState("");
  const [address, setAddress] = useState(signerAddress);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState("");
  const [signed, setSigned] = useState(false);
  const [pending, startTransition] = useTransition();
  useResizingPad(pad);

  if (signed) return <p role="status" className="font-medium">{texts.thanksTitle}</p>;

  return (
    <form
      aria-label={texts.signTitle}
      className="flex flex-col gap-3 rounded-lg border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        const signaturePng = !pad.current || pad.current.isEmpty() ? "" : pad.current.getCanvas().toDataURL("image/png");
        setError("");
        startTransition(async () => {
          try {
            const answer = await signPortalWaiver(token, waiverId, { signerName: name, signaturePng, signerAddress: address, consent, seen: version });
            if (answer.ok) setSigned(true);
            else setError(answer.error);
          } catch {
            setError("generic");
          }
        });
      }}
    >
      <h3 className="font-semibold">{texts.signTitle}</h3>
      <div className="flex flex-col gap-2">
        <Label htmlFor="waiver-name">{texts.signerName}</Label>
        <Input id="waiver-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={200} required />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="waiver-address">{texts.signerAddress}</Label>
        <Input id="waiver-address" value={address} onChange={(e) => setAddress(e.target.value)} autoComplete="street-address" maxLength={300} required />
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span id="waiver-signature" className="text-sm font-medium">{padTexts.signature}</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => pad.current?.clear()}>
            {padTexts.clear}
          </Button>
        </div>
        {/* White in every theme, because the ink is dark and it is printed on paper. */}
        <SignatureCanvas
          ref={pad}
          clearOnResize={false}
          penColor="#111827"
          canvasProps={{ className: "h-40 w-full touch-none rounded-lg border bg-white", "aria-labelledby": "waiver-signature", role: "img" }}
        />
      </div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 size-5 shrink-0" required />
        <span>{texts.consent}</span>
      </label>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {texts.errors[error as keyof Texts["errors"]] ?? texts.errors.generic}
        </p>
      )}
      <Button type="submit" disabled={pending} className="h-12 text-base">
        {pending ? padTexts.sending : texts.sign}
      </Button>
    </form>
  );
}
