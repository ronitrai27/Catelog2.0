"use client";

import { MascotStack } from "./HeadingMascot";
import { ChefMascot } from "@/modules/space/components/chef-mascot/chef-mascot";
import { useIsMobile } from "@/hooks/use-mobile";
import SiteNav from "./SiteNav";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { motion } from "framer-motion";
import { Play, PlaneTakeoffIcon, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ComingSoon } from "@/modules/web/components/ComingSoon";

const SLIDE_MS = 4000;
const SLIDES = [
  { file: "hero", alt: "Building a pipeline in the Catelog chat" },
  { file: "home-agent", alt: "Running an agent in Catelog" },
  { file: "home-marketplace", alt: "The Catelog marketplace" },
];

export default function Hero({ children }: { children?: React.ReactNode }) {
  // the landing page is always light; the preview shows the dark app only when the visitor asks for it
  const [dark, setDark] = useState(false);
  const [slide, setSlide] = useState(0);
  const isMobile = useIsMobile();

  return (
    <div className="nexora-hero-root h-screen w-full overflow-y-auto overflow-x-hidden bg-white select-none font-body">
      <div className="relative min-h-screen flex flex-col overflow-hidden">
        {/* Scoped Styling and Fonts without touching global.css */}
        <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600;700&display=swap');

        .nexora-hero-root {
          --background: 0 0% 100%;
          --foreground: 210 14% 17%;
          --primary: 210 14% 17%;
          --primary-foreground: 0 0% 100%;
          --secondary: 0 0% 96%;
          --secondary-foreground: 0 0% 9%;
          --muted: 0 0% 96%;
          --muted-foreground: 184 5% 55%;
          --accent: 239 84% 67%;
          --accent-foreground: 0 0% 100%;
          --border: 0 0% 90%;
          --ring: 239 84% 67%;
          --radius: 0.5rem;
          --font-display: 'Instrument Serif', Georgia, serif;
          --font-body: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
          --shadow-dashboard: 0 25px 80px -12px rgba(0, 0, 0, 0.08), 0 0 0 1px rgba(0, 0, 0, 0.06);
          font-family: var(--font-body);
          color: hsl(var(--foreground));
        }

        .font-display {
          font-family: var(--font-display);
        }

        .font-body {
          font-family: var(--font-body);
        }

        .dashboard-glass {
          background: rgba(255, 255, 255, 0.4);
          border: 1px solid rgba(255, 255, 255, 0.5);
          box-shadow: 0 25px 80px -12px rgba(0, 0, 0, 0.08), 0 0 0 1px rgba(0, 0, 0, 0.06);
          backdrop-filter: blur(16px);
          -webkit-backdrop-filter: blur(16px);
        }
      `}</style>

        {/* Background Video */}
        <video
          autoPlay
          loop
          muted
          playsInline
          className="absolute inset-x-0 -top-40 w-full h-[calc(100%+10rem)] object-cover object-bottom z-0 pointer-events-none opacity-90"
        >
          <source
            src="https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260319_015952_e1deeb12-8fb7-4071-a42a-60779fc64ab6.mp4"
            type="video/mp4"
          />
        </video>

        {/* Subtle overlay gradient to ensure high readability */}
        <div className="absolute inset-0 bg-gradient-to-b from-white/15 via-transparent to-white/40 pointer-events-none z-[1]" />

        <SiteNav />

        {/* Hero Content */}
        <main className="relative z-10 flex flex-col items-center w-full flex-1 px-4 pb-10 mt-10">
          {/* 1. Badge */}
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: "easeOut" }}
            className="mb-4 md:mb-6"
          >
            <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-4 py-1.5 text-sm text-muted-foreground font-inter font-medium shadow-[0_2px_8px_rgba(0,0,0,0.03)] backdrop-blur-md">
              <span>The Internet of Intelligence ✨</span>
            </div>
          </motion.div>

          {/* 2. Headline */}
          <motion.h1
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.1, ease: "easeOut" }}
            className="text-center font-display text-5xl md:text-6xl lg:text-[5.2rem] leading-[0.98] tracking-tight text-foreground max-w-4xl px-2"
          >
            <span className="block">
              Your Agent{" "}
              <span className="whitespace-nowrap">
                Economy
                <MascotStack />
              </span>
            </span>
            <span className="block mt-1">Unleashed</span>
          </motion.h1>

          {/* 3. Subheadline */}
          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.2, ease: "easeOut" }}
            className="mt-4 text-center text-base md:text-lg text-muted-foreground max-w-[650px] leading-relaxed font-body px-4"
          >
            <span className="italic">
              Your agents weren't built to sit idle.
            </span>{" "}
            <br />
            Your Next Hire isn't Human. It's Autonomous.
          </motion.p>

          {/* 4. CTA Buttons */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.3, ease: "easeOut" }}
            className="mt-5 flex items-center gap-3"
          >
            <ComingSoon className="h-11 px-6" />

            <button
              type="button"
              aria-label="Watch demo video"
              className="h-11 w-11 flex items-center justify-center rounded-full border-0 bg-background shadow-[0_2px_12px_rgba(0,0,0,0.08)] hover:bg-background/80 transition-all hover:scale-105 active:scale-95 cursor-pointer"
            >
              <Play className="h-4 w-4 fill-foreground text-foreground translate-x-0.5" />
            </button>

            <button
              type="button"
              aria-label={
                dark ? "Show the light preview" : "Show the dark preview"
              }
              title={dark ? "Light preview" : "Dark preview"}
              aria-pressed={dark}
              onClick={() => setDark(!dark)}
              className="h-11 w-11 flex items-center justify-center rounded-full border-0 bg-background shadow-[0_2px_12px_rgba(0,0,0,0.08)] hover:bg-background/80 transition-all hover:scale-105 active:scale-95 cursor-pointer"
            >
              {dark ? (
                <Sun className="h-4 w-4 text-foreground" />
              ) : (
                <Moon className="h-4 w-4 text-foreground" />
              )}
            </button>
          </motion.div>

          {/* 5. Dashboard Preview */}
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, delay: 0.5, ease: "easeOut" }}
            className="relative mt-20 w-full max-w-5xl shrink-0 md:mt-8"
          >
            {/* Chef holds on to the top right of the preview */}
            <ChefMascot showcase scale={isMobile ? 28 : 46} className="right-1 md:right-4" />
            <div className="dashboard-glass rounded-2xl p-3 md:p-4">
              {/* every screenshot stacked, so switching cross-fades without a jump; the first sizes the box */}
              <div className="relative overflow-hidden rounded-xl border border-black/[0.06] shadow-sm">
                <Image
                  src="/hero-white.png"
                  alt=""
                  aria-hidden
                  width={2786}
                  height={1468}
                  priority
                  className="w-full h-auto invisible"
                />
                {SLIDES.flatMap((sl, i) =>
                  (["white", "black"] as const).map((tone) => {
                    const on = i === slide && (tone === "black") === dark;
                    return (
                      <Image
                        key={`${sl.file}-${tone}`}
                        src={`/${sl.file}-${tone}.png`}
                        alt={on ? sl.alt : ""}
                        aria-hidden={!on}
                        fill
                        priority={i === 0}
                        sizes="(min-width: 1024px) 1024px, 100vw"
                        className={`object-cover object-top transition-opacity duration-700 ${on ? "opacity-100" : "opacity-0"}`}
                      />
                    );
                  }),
                )}
              </div>
              {/* one bar per screenshot: the current one fills in 4 seconds, then the next one starts */}
              <div
                className="mt-3 flex gap-2 px-1"
                role="tablist"
                aria-label="App previews"
              >
                {SLIDES.map((sl, i) => (
                  <button
                    key={sl.file}
                    type="button"
                    role="tab"
                    aria-selected={i === slide}
                    aria-label={sl.alt}
                    onClick={() => setSlide(i)}
                    className="group flex-1 cursor-pointer py-1.5"
                  >
                    <span className="block h-1 w-full overflow-hidden rounded-full bg-black/10">
                      {i < slide && (
                        <span className="block h-full w-full rounded-full bg-neutral-900/70" />
                      )}
                      {i === slide && (
                        <motion.span
                          key={`bar-${slide}`}
                          initial={{ width: "0%" }}
                          animate={{ width: "100%" }}
                          transition={{
                            duration: SLIDE_MS / 1000,
                            ease: "linear",
                          }}
                          onAnimationComplete={() =>
                            setSlide((n) => (n + 1) % SLIDES.length)
                          }
                          className="block h-full rounded-full bg-neutral-900"
                        />
                      )}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </motion.div>
        </main>
      </div>
      {children}
    </div>
  );
}
