import { NextRequest, NextResponse } from "next/server";
import { getDigestChartFromDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const chart = await getDigestChartFromDb(id || "");
  if (!chart) {
    return new NextResponse("Not found", { status: 404 });
  }

  return new NextResponse(new Uint8Array(chart.data), {
    status: 200,
    headers: {
      "Content-Type": chart.mimeType,
      "Content-Length": String(chart.data.length),
      "Cache-Control": "public, max-age=2592000, immutable",
    },
  });
}
