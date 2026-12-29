import { readDemoFile } from "@/lib/demo/store";
import { isDemoSession } from "@/lib/demo/session";
import { notFound, unauthorized } from "@/lib/api/respond";

export async function GET(
  _request: Request,
  { params }: { params: { path: string[] } },
) {
  if (!isDemoSession()) {
    return unauthorized();
  }

  const storagePath = params.path
    .map((part) => decodeURIComponent(part))
    .join("/");
  const bytes = readDemoFile(storagePath);

  if (!bytes) {
    return notFound();
  }

  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": "inline",
    },
  });
}
