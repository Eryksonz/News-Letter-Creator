import { NextRequest, NextResponse } from "next/server";
import JSZip from "jszip";
import { normalizeProfile } from "@/lib/catalog";
import { buildStandaloneRepoFiles, suggestRepoName } from "@/lib/repoBuilder";
import type { NewsletterProfile } from "@/lib/types";

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { profile?: NewsletterProfile; repoName?: string };
    const profile = normalizeProfile(body.profile || {});
    const repoName = (body.repoName || suggestRepoName(profile))
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "my-daily-briefing";

    const files = buildStandaloneRepoFiles(profile);
    const zip = new JSZip();
    const folder = zip.folder(repoName)!;
    for (const [filePath, content] of Object.entries(files)) {
      folder.file(filePath, content);
    }

    const bytes = await zip.generateAsync({ type: "uint8array" });
    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${repoName}.zip"`,
      },
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate ZIP" },
      { status: 400 }
    );
  }
}
