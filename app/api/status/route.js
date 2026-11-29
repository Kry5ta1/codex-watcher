import { NextResponse } from "next/server";
import { loadStatus } from "../../../lib/codex.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const headers = { "Cache-Control": "no-store" };
  const host = request.headers.get("host") ?? "";
  if (!/^(?:127\.0\.0\.1|localhost|\[::1\])(?::[0-9]{1,5})?$/i.test(host) ||
      request.headers.get("sec-fetch-site") === "cross-site") {
    return NextResponse.json({ error: "状态接口仅供本机页面使用。" }, { status: 403, headers });
  }
  const status = await loadStatus();
  return NextResponse.json(status, { headers });
}
