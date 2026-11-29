"use client";

import { useState } from "react";
import { Clapperboard, Image as ImageIcon } from "lucide-react";
import type { MediaDTO } from "@/lib/types";
import { fmtTime } from "./ui";

/**
 * Picture for a gallery item, with its type and length on it. Videos use a server-made poster frame:
 * iPad Safari does not paint the first frame of a <video>, which left tiles blank.
 */
export function MediaTile({ m, badges = true }: { m: MediaDTO; badges?: boolean }) {
  const isVideo = m.mime.startsWith("video/");
  // 0 = server poster, 1 = the video's own frame (if the poster failed), 2 = placeholder.
  const [stage, setStage] = useState(0);
  const src = isVideo ? `/api/media/${m.id}/filmstrip?poster=1` : m.url;
  return (
    <>
      {stage === 1 && isVideo ? (
        <video src={`${m.url}#t=0.5`} muted playsInline preload="metadata" onError={() => setStage(2)} className="size-full object-cover" />
      ) : stage >= 1 ? (
        <span className="flex size-full flex-col items-center justify-center gap-1 bg-elev px-2 text-center text-[11px] text-muted">
          {isVideo ? <Clapperboard className="size-5" /> : <ImageIcon className="size-5" />}
          <span className="line-clamp-2 break-all">{m.originalName}</span>
        </span>
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" draggable={false} onError={() => setStage(isVideo ? 1 : 2)} className="size-full object-cover" />
      )}
      {badges && (
        <span className="pointer-events-none absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded-md bg-black/75 px-1.5 py-0.5 text-[11px] font-semibold backdrop-blur">
          {isVideo ? <Clapperboard className="size-3" /> : <ImageIcon className="size-3" />}
          {isVideo ? (m.duration ? <span className="tabular">{fmtTime(m.duration)}</span> : "Video") : "Photo"}
        </span>
      )}
    </>
  );
}
