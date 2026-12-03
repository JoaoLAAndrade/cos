// Shrinks photos in the browser before upload: the free storage plan is small.

/** The size that fits within maxPx on the longer side, same proportion, never larger. */
export function targetSize(width: number, height: number, maxPx: number) {
  const scale = Math.min(1, maxPx / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Images become JPEG. Anything else, or an image the browser cannot read, comes back as it is. */
export async function compressImage(file: File, { maxPx = 1600, quality = 0.7 } = {}): Promise<File> {
  if (!file.type.startsWith("image/")) return file;
  // Photos taken sideways carry their rotation in the metadata.
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (!bitmap) return file;
  const { width, height } = targetSize(bitmap.width, bitmap.height, maxPx);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return file;
  // JPEG has no transparency, which would otherwise turn black.
  context.fillStyle = "#fff";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!blob) return file;
  return new File([blob], `${file.name.replace(/\.[^.]*$/, "")}.jpg`, { type: "image/jpeg" });
}
