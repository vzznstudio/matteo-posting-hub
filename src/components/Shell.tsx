"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { motion, MotionConfig } from "motion/react";
import { BarChart3, GalleryHorizontalEnd, CalendarClock, CalendarRange, Coins, Contact, Images, LogOut, PlusSquare, Settings2, Sparkles, UsersRound } from "lucide-react";
import { ToastProvider } from "./ui";

const NAV: { href: string; label: string; short?: string; icon: typeof Images }[] = [
  { href: "/", label: "Create", icon: PlusSquare },
  { href: "/queue", label: "Queue", icon: CalendarClock },
  { href: "/gallery", label: "Gallery", icon: Images },
  { href: "/research", label: "Research", icon: Sparkles },
  { href: "/carousels", label: "Carousels", icon: GalleryHorizontalEnd },
  { href: "/statistics", label: "Statistics", short: "Stats", icon: BarChart3 },
  { href: "/planner", label: "Planner", icon: CalendarRange },
  { href: "/credits", label: "Credits", icon: Coins },
  { href: "/setup", label: "Setup", icon: UsersRound },
  { href: "/characters", label: "Character references", short: "Characters", icon: Contact },
  { href: "/settings", label: "Settings", icon: Settings2 },
];

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));

  // The phone tab bar scrolls sideways: keep the current page's tab in view.
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const bar = tabs.current, on = bar?.querySelector<HTMLElement>("[aria-current]");
    if (bar && on) bar.scrollLeft = on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2;
  }, [path]);

  async function signOut() {
    await fetch("/api/login", { method: "DELETE" });
    router.push("/login");
  }

  return (
    <MotionConfig reducedMotion="user">
      <ToastProvider>
        <div className="md:flex">
          {/* Desktop rail */}
          <aside className="hidden md:flex sticky top-0 h-dvh w-[76px] shrink-0 flex-col border-r border-line px-3 pt-8 pb-5 lg:w-[244px] xl:w-[272px]">
            <Link href="/" aria-label="Matteo's Posting Hub" className="mb-10 block px-3">
              <span className="font-display text-[20px] lg:hidden">M</span>
              <span className="hidden font-display text-[20px] leading-[1.05] tracking-[-0.01em] lg:inline">
                Matteo&rsquo;s
                <br />
                Posting Hub
              </span>
            </Link>
            <nav className="flex flex-1 flex-col gap-1">
              {NAV.map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  title={label}
                  className={`group relative flex min-h-12 items-center gap-4 rounded-xl px-3 py-3 text-[15px] transition-colors hover:bg-elev ${
                    active(href) ? "font-semibold text-ink" : "text-ink/85"
                  }`}
                >
                  {active(href) && (
                    <motion.span
                      layoutId="nav-active"
                      className="absolute inset-0 rounded-xl bg-elev"
                      transition={{ type: "spring", stiffness: 500, damping: 40 }}
                    />
                  )}
                  <Icon
                    className="relative size-[22px] transition-transform duration-300 ease-[var(--ease-out-expo)] group-hover:scale-110"
                    strokeWidth={active(href) ? 2.4 : 1.8}
                  />
                  <span className="relative hidden lg:inline">{label}</span>
                </Link>
              ))}
            </nav>
            <button
              onClick={signOut}
              title="Sign out"
              className="flex min-h-12 items-center gap-4 rounded-xl px-3 py-3 text-[15px] text-muted transition-colors hover:bg-elev hover:text-ink"
            >
              <LogOut className="size-[22px]" strokeWidth={1.8} />
              <span className="hidden lg:inline">Sign out</span>
            </button>
          </aside>

          {/* Mobile top bar */}
          <header className="sticky top-0 z-30 flex h-12 items-center justify-center bg-bg/70 px-4 backdrop-blur-xl backdrop-saturate-150 md:hidden" style={{ paddingTop: "env(safe-area-inset-top)" }}>
            <span className="font-display text-[16px] tracking-[-0.01em]">
              Matteo&rsquo;s Posting Hub
            </span>
          </header>

          <main className="min-w-0 flex-1 pb-28 md:pb-0">{children}</main>

          {/* Mobile tab bar: iOS 26 style floating Liquid Glass pill with a sliding selection. */}
          <nav
            className="fixed inset-x-3 z-30 md:hidden"
            style={{ bottom: "max(10px, env(safe-area-inset-bottom))" }}
          >
            <div ref={tabs} className="glass no-scrollbar relative mx-auto flex h-[62px] max-w-[460px] items-center overflow-x-auto rounded-full p-1">
              {NAV.map(({ href, label, short, icon: Icon }) => {
                const on = active(href);
                return (
                  <Link
                    key={href}
                    href={href}
                    aria-label={label}
                    aria-current={on ? "page" : undefined}
                    className={`relative flex h-full min-w-[58px] flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-[10px] font-medium transition-colors active:scale-95 ${on ? "text-accent" : "text-ink/75"}`}
                  >
                    {on && (
                      <motion.span
                        layoutId="tab-active"
                        className="absolute inset-0 rounded-full bg-white/[0.12]"
                        transition={{ type: "spring", stiffness: 520, damping: 38 }}
                      />
                    )}
                    <Icon className="relative size-[22px]" strokeWidth={on ? 2.3 : 1.8} />
                    <span className="relative">{short ?? label}</span>
                  </Link>
                );
              })}
            </div>
          </nav>
        </div>
      </ToastProvider>
    </MotionConfig>
  );
}
