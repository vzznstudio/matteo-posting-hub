import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { approveCarousel, dropCarousel, rejectCarousel, remakeCarousel, retryCarousel } from "@/lib/carousels";

type Ctx = { params: Promise<{ id: string }> };

// Body: { action: "approve" (now?: true posts right away) | "reject" (note?) | "remake" (note) | "retry" | "drop" } or { captionEn?, captionIt? } while it waits for approval.
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const b = await req.json().catch(() => ({}));
  const note = typeof b.note === "string" ? b.note : "";
  try {
    if (b.action === "approve") await approveCarousel(id, b.now === true);
    else if (b.action === "reject") await rejectCarousel(id, note);
    else if (b.action === "remake") await remakeCarousel(id, note);
    else if (b.action === "retry") await retryCarousel(id);
    else if (b.action === "drop") await dropCarousel(id);
    else {
      const data: { captionEn?: string; captionIt?: string } = {};
      for (const k of ["captionEn", "captionIt"] as const) if (typeof b[k] === "string" && b[k].trim()) data[k] = b[k].trim().slice(0, 2200);
      if (!Object.keys(data).length) throw new Error("Nothing to do");
      if (!(await db.carousel.updateMany({ where: { id, status: "review" }, data })).count) throw new Error("Change the caption in the Queue once it is scheduled");
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
