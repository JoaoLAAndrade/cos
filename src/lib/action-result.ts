// `error` is a translation key, never a ready-made sentence.
export type ActionResult = { ok: true } | { ok: false; error: string };
