import { Shell } from "@/components/Shell";
import { CarouselsClient } from "@/components/CarouselsClient";
import { getCarousels } from "@/lib/carousels";

export const dynamic = "force-dynamic";

export default async function CarouselsPage() {
  const data = await getCarousels();
  return (
    <Shell>
      <CarouselsClient {...data} />
    </Shell>
  );
}
