"use client";

import { type FormEvent, type RefObject, useEffect, useRef, useState, useTransition } from "react";
import SignatureCanvas from "react-signature-canvas";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/action-result";
import type en from "../../../../messages/en.json";

type Texts = (typeof en.documents)["public"];

type Props = {
  pdfHref: string;
  texts: Texts;
  /** Server actions already bound to the token of the link. */
  accept: (input: { signerName: string; signaturePng: string; consent: boolean }) => Promise<ActionResult>;
  decline: (input: { signerName: string; reason: string }) => Promise<ActionResult>;
};

/** The drawing area is measured in pixels; turning the phone changes its width. */
export function useResizingPad(pad: RefObject<SignatureCanvas | null>) {
  useEffect(() => {
    let width = pad.current?.getCanvas().offsetWidth;
    function resize() {
      const canvas = pad.current?.getCanvas();
      if (!canvas || canvas.offsetWidth === width) return;
      width = canvas.offsetWidth;
      const ratio = Math.max(window.devicePixelRatio || 1, 1);
      canvas.width = canvas.offsetWidth * ratio;
      canvas.height = canvas.offsetHeight * ratio;
      canvas.getContext("2d")?.scale(ratio, ratio);
      pad.current?.clear();
    }
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [pad]);
}

/** Texts arrive as props: a client document speaks its own language, not the visitor's cookie. */
export function SignForm({ pdfHref, texts, accept: sendAccept, decline: sendDecline }: Props) {
  const pad = useRef<SignatureCanvas>(null);
  const [name, setName] = useState("");
  const [consent, setConsent] = useState(false);
  const [reason, setReason] = useState("");
  const [declineName, setDeclineName] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<"" | "accepted" | "declined">("");
  const [pending, startTransition] = useTransition();

  useResizingPad(pad);

  const message = (key: string) => texts.errors[key as keyof Texts["errors"]] ?? texts.errors.generic;

  function send(done: "accepted" | "declined", action: () => Promise<ActionResult>) {
    setError("");
    startTransition(async () => {
      try {
        const answer = await action();
        if (answer.ok) setResult(done);
        else setError(answer.error);
      } catch {
        setError("generic");
      }
    });
  }

  function accept(event: FormEvent) {
    event.preventDefault();
    if (!pad.current || pad.current.isEmpty()) return setError("signatureRequired");
    const signaturePng = pad.current.getCanvas().toDataURL("image/png");
    send("accepted", () => sendAccept({ signerName: name, signaturePng, consent }));
  }

  function decline(event: FormEvent) {
    event.preventDefault();
    send("declined", () => sendDecline({ signerName: declineName, reason }));
  }

  if (result) {
    return (
      <div role="status" className="flex flex-col gap-2 rounded-lg border bg-muted p-4">
        <p className="font-semibold">{result === "accepted" ? texts.thanksTitle : texts.declinedTitle}</p>
        <p className="text-sm">{result === "accepted" ? texts.thanksHelp : texts.declinedHelp}</p>
        {result === "accepted" && (
          <a href={pdfHref} className="w-fit font-medium underline">
            {texts.downloadSigned}
          </a>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={accept} className="flex flex-col gap-3 rounded-lg border p-4">
        <h2 className="text-lg font-semibold">{texts.acceptTitle}</h2>
        <div className="flex flex-col gap-2">
          <Label htmlFor="signer-name">{texts.fullName}</Label>
          <Input id="signer-name" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required />
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span id="signature-label" className="text-sm font-medium">{texts.signature}</span>
            <Button type="button" variant="ghost" size="sm" onClick={() => pad.current?.clear()}>
              {texts.clear}
            </Button>
          </div>
          {/* White in every theme, because the ink is dark and it is printed on paper. */}
          <SignatureCanvas
            ref={pad}
            clearOnResize={false}
            penColor="#111827"
            canvasProps={{ className: "h-40 w-full touch-none rounded-lg border bg-white", "aria-labelledby": "signature-label", role: "img" }}
          />
        </div>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} className="mt-0.5 size-5 shrink-0" required />
          <span>{texts.consent}</span>
        </label>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {message(error)}
          </p>
        )}
        <Button type="submit" disabled={pending} className="h-12 text-base">
          {pending ? texts.sending : texts.accept}
        </Button>
      </form>
      <details className="rounded-lg border p-4">
        <summary className="cursor-pointer text-sm underline">{texts.declineTitle}</summary>
        <form onSubmit={decline} className="flex flex-col gap-3 pt-3">
          <div className="flex flex-col gap-2">
            <Label htmlFor="decline-name">{texts.fullName}</Label>
            <Input id="decline-name" autoComplete="name" value={declineName} onChange={(event) => setDeclineName(event.target.value)} required />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="decline-reason">{texts.reason}</Label>
            <Textarea id="decline-reason" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={2000} />
          </div>
          <Button type="submit" variant="outline" disabled={pending}>
            {texts.decline}
          </Button>
        </form>
      </details>
    </div>
  );
}
