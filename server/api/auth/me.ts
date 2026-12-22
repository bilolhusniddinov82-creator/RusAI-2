import { NextResponse } from "next/server";
import { dbEnabled } from "@/server/db";
import { getSessionUser } from "@/server/auth";

/** { authEnabled, user } — authEnabled is false until DATABASE_URL is configured. */
export async function GET() {
  const user = await getSessionUser();
  return NextResponse.json(
    { authEnabled: dbEnabled(), user },
    { headers: { "cache-control": "no-store" } }
  );
}
