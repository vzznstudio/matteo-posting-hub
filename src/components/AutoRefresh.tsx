"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Keeps an open page current: reloads its data every minute while it is on screen, and when you come back to it. */
export function AutoRefresh({ seconds = 60 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const load = () => { if (document.visibilityState === "visible") router.refresh(); };
    const t = setInterval(load, seconds * 1000);
    document.addEventListener("visibilitychange", load);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", load); };
  }, [router, seconds]);
  return null;
}
