import { Shell } from "@/components/Shell";
import { AutoRefresh } from "@/components/AutoRefresh";
import { CarouselPlanner } from "@/components/CarouselPlanner";
import { getCarousels } from "@/lib/carousels";
import { isoDay } from "@/lib/extras";
import { localDate } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

export default async function CarouselPlannerPage() {
  const data = await getCarousels();
  const now = new Date(), l = localDate(now, data.timezone);
  return (
    <Shell>
      <AutoRefresh />
      <CarouselPlanner {...data} now={now.toISOString()} today={isoDay(l.y, l.m, l.d)} />
    </Shell>
  );
}
