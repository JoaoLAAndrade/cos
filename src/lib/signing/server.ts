// What every document signed by a public link shares (proposal and change order).
import "server-only";
import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import type { ActionResult } from "@/lib/action-result";
import type { Org } from "@/lib/documents/snapshot";
import type { Signature } from "@/lib/pdf/render";
import { parseAccept, parseDecline, type ProposalState } from "@/lib/proposals/rules";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { hashToken } from "@/lib/tokens";
import { clientIp } from "./client-ip";

/** The company logo as it is now. A replaced logo no longer exists, so a document may have none. */
export async function loadLogo(snapshot: { org: Org }): Promise<Uint8Array | undefined> {
  if (!snapshot.org.logoPath) return undefined;
  const { data } = await createAdminSupabase().storage.from("logos").download(snapshot.org.logoPath);
  return data ? new Uint8Array(await data.arrayBuffer()) : undefined;
}

async function download(bucket: string, path: string): Promise<Uint8Array> {
  const { data, error } = await createAdminSupabase().storage.from(bucket).download(path);
  if (error) throw new Error(`file unavailable: ${error.message}`);
  return new Uint8Array(await data.arrayBuffer());
}

type DocumentType = "proposal" | "change_order";
type Row = { id: string; organization_id: string; job_id: string; number: string; signed_pdf_path: string | null };

const filePrefix = (type: DocumentType) => type.replace("_", "-");

/**
 * The signed PDF of an accepted document. It is made and stored once; if that
 * failed right after the signature, the next download makes it.
 * The caller has already checked who is asking.
 */
export async function storedSignedPdf(
  type: DocumentType,
  row: Row,
  render: (signature: Signature) => Promise<Uint8Array>,
  record: (path: string) => PromiseLike<{ error: { message: string } | null }>,
): Promise<Uint8Array> {
  if (row.signed_pdf_path) return download("documents", row.signed_pdf_path);
  const admin = createAdminSupabase();

  const signature = await admin
    .from("signatures")
    .select("signer_name, signature_path, signed_at")
    .eq("organization_id", row.organization_id)
    .eq("document_type", type)
    .eq("document_id", row.id)
    .eq("action", "accepted")
    .single();
  if (signature.error) throw new Error(`signature unavailable: ${signature.error.message}`);

  const bytes = await render({
    name: signature.data.signer_name,
    signedAt: signature.data.signed_at,
    imagePng: await download("signatures", signature.data.signature_path!),
  });

  const path = `${row.organization_id}/${row.job_id}/${filePrefix(type)}-${row.number}.pdf`;
  const uploaded = await admin.storage.from("documents").upload(path, Buffer.from(bytes), { contentType: "application/pdf" });
  // An existing file wins: a signed document is never overwritten.
  if (uploaded.error && !/exists|duplicate/i.test(uploaded.error.message)) {
    throw new Error(`signed document not stored: ${uploaded.error.message}`);
  }
  const stored = uploaded.error ? await download("documents", path) : bytes;
  const saved = await record(path);
  if (saved.error) throw new Error(`signed document not recorded: ${saved.error.message}`);
  return stored;
}

export function pdfResponse(bytes: Uint8Array, name: string) {
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}

// Answers of a public link: no sign-in, the token is the only credential, and
// nothing about the company or the database goes back to the visitor.

const failed = (error: string): ActionResult => ({ ok: false, error });

export async function visitor() {
  const list = await headers();
  // The database accepts null for both; the generated types do not say so.
  return { p_ip: clientIp(list) as string, p_user_agent: list.get("user-agent")?.slice(0, 500) as string };
}

export const statusOf = (data: unknown) => (data as { status?: string } | null)?.status;

export type SignableLink = { type: DocumentType; row: Row; state: ProposalState; makeSignedPdf: () => Promise<unknown> };

export async function acceptByLink(token: string, input: unknown, find: () => Promise<SignableLink | null>): Promise<ActionResult> {
  const parsed = parseAccept(input);
  if (!parsed.ok) return failed(parsed.error);
  const link = await find();
  if (!link) return failed("invalidLink");
  if (link.state === "accepted") return failed("alreadyAccepted");
  // Checked before the upload, so a dead link cannot fill the storage.
  if (link.state !== "open") return failed("invalidLink");

  const { type, row } = link;
  const admin = createAdminSupabase();
  // A new name per attempt: of two clicks, only the file of the one that counts stays.
  const path = `${row.organization_id}/${row.job_id}/${filePrefix(type)}-${row.number}-${randomUUID()}.png`;
  const bucket = admin.storage.from("signatures");
  if ((await bucket.upload(path, parsed.image, { contentType: "image/png" })).error) return failed("generic");

  const { data, error } = await admin.rpc(`accept_${type}`, {
    p_token_hash: hashToken(token),
    p_signer_name: parsed.signerName,
    p_signature_path: path,
    ...(await visitor()),
  });
  // The file stays on an error: the answer may have been lost after the signature was saved.
  if (error) return failed("generic");
  if (statusOf(data) !== "accepted") {
    await bucket.remove([path]);
    return failed(statusOf(data) === "already_accepted" ? "alreadyAccepted" : "invalidLink");
  }

  try {
    await link.makeSignedPdf();
  } catch (cause) {
    // The acceptance is already saved; the PDF is made again on the first download.
    console.error("signed PDF", cause);
  }
  return { ok: true };
}

export async function declineByLink(token: string, input: unknown, find: () => Promise<SignableLink | null>): Promise<ActionResult> {
  const parsed = parseDecline(input);
  if (!parsed.ok) return failed(parsed.error);
  const link = await find();
  if (!link) return failed("invalidLink");
  const { data, error } = await createAdminSupabase().rpc(`decline_${link.type}`, {
    p_token_hash: hashToken(token),
    p_signer_name: parsed.signerName,
    p_reason: parsed.reason,
    ...(await visitor()),
  });
  if (error) return failed("generic");
  const status = statusOf(data);
  return status === "declined" || status === "already_declined" ? { ok: true } : failed("invalidLink");
}
