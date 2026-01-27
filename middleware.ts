import { type NextRequest, NextResponse } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  const { user, supabaseResponse } = await updateSession(request);

  // Redirect to login if not authenticated and accessing protected routes
  if (!user) {
    const protectedPaths = ["/profile", "/onboarding", "/documents"];
    const isProtectedRoute = protectedPaths.some((path) =>
      request.nextUrl.pathname.startsWith(path)
    );

    if (isProtectedRoute) {
      return NextResponse.redirect(new URL("/login", request.url));
    }
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/profile/:path*",
    "/onboarding/:path*",
    "/documents/:path*",
  ],
};
