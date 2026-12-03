// `error` is a translation key, never a ready-made sentence.
/** `params` fill the placeholders of the translation, such as a date. */
export type ActionResult = { ok: true } | { ok: false; error: string; params?: Record<string, string> };
