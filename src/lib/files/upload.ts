// Runs in the browser: the file goes straight to storage as the signed-in user, under row level security.
import { createBrowserSupabase } from "../supabase/client";
import { compressImage } from "./compress";

export const JOB_FILES = "job-files";
const MAX_BYTES = 5 * 1024 * 1024;
const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

/** `message` is a translation key. */
export class UploadError extends Error {
  constructor(key: "fileType" | "fileTooLarge" | "uploadFailed") {
    super(key);
  }
}

export async function uploadJobFile(input: {
  orgId: string;
  jobId: string;
  file: File;
  dailyLogId?: string;
}): Promise<{ fileId: string; path: string }> {
  const file = await compressImage(input.file);
  const extension = EXTENSIONS[file.type];
  if (!extension) throw new UploadError("fileType");
  if (file.size === 0 || file.size > MAX_BYTES) throw new UploadError("fileTooLarge");

  const supabase = createBrowserSupabase();
  const bucket = supabase.storage.from(JOB_FILES);
  const path = `${input.orgId}/${input.jobId}/${crypto.randomUUID()}.${extension}`;
  const stored = await bucket.upload(path, file, { contentType: file.type });
  if (stored.error) throw new UploadError("uploadFailed");
  const row = await supabase
    .from("files")
    .insert({
      organization_id: input.orgId,
      job_id: input.jobId,
      storage_path: path,
      mime_type: file.type,
      size_bytes: file.size,
      // Only sent once daily logs exist: until then the database refuses the column.
      ...(input.dailyLogId ? { daily_log_id: input.dailyLogId } : {}),
    })
    .select("id")
    .single();
  if (row.error) {
    await bucket.remove([path]);
    throw new UploadError("uploadFailed");
  }
  return { fileId: row.data.id, path };
}

export const COMPLIANCE_FILES = "compliance";

/** A W-9 or COI file. The stored name is generated: the original one could carry the TIN. */
export async function uploadComplianceFile(input: { orgId: string; contactId: string; file: File }): Promise<string> {
  const file = await compressImage(input.file);
  const extension = file.type === "image/webp" ? undefined : EXTENSIONS[file.type];
  if (!extension) throw new UploadError("fileType");
  if (file.size === 0 || file.size > MAX_BYTES) throw new UploadError("fileTooLarge");
  const path = `${input.orgId}/${input.contactId}/${crypto.randomUUID()}.${extension}`;
  const stored = await createBrowserSupabase().storage.from(COMPLIANCE_FILES).upload(path, file, { contentType: file.type });
  if (stored.error) throw new UploadError("uploadFailed");
  return path;
}
