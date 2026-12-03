import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

// Only keeps the session fresh; each page decides who may see it (requireUser).
export function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
