import { NextResponse } from "next/server";

// Where the Express API runs. On Vercel, API_URL is the live address.
const API_URL = process.env.API_URL || "http://localhost:4000";

// The browser only talks to this site. This passes every /api request to Express.
// It runs on the server, so the browser never sees PROXY_SECRET.
export function proxy(request) {
  const headers = new Headers(request.headers);
  // Vercel writes the visitor's address here, and removes what the visitor wrote.
  const visitorIp = (headers.get("x-forwarded-for") || "").split(",")[0].trim();

  // Always set both, also when they are empty. set() replaces what the visitor sent.
  headers.set("x-proxy-secret", process.env.PROXY_SECRET || "");
  headers.set("x-visitor-ip", visitorIp);

  const { pathname, search } = request.nextUrl;
  return NextResponse.rewrite(new URL(API_URL + pathname + search), { request: { headers } });
}

export const config = { matcher: "/api/:path*" };
