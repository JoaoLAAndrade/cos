import { useTranslations } from "next-intl";

/** Thumbnails of a log; tapping one opens the photo. */
export function PhotoGrid({ photos }: { photos: { id: string; url: string }[] }) {
  const t = useTranslations("dailyLogs");
  if (!photos.length) return null;
  return (
    <ul className="grid grid-cols-3 gap-2">
      {photos.map((photo, index) => (
        <li key={photo.id}>
          <a href={photo.url} target="_blank" rel="noreferrer" className="block">
            {/* A short-lived signed address: the image optimizer would cache a private photo. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo.url} alt={t("photo", { number: index + 1 })} className="aspect-square w-full rounded-md border object-cover" />
          </a>
        </li>
      ))}
    </ul>
  );
}
