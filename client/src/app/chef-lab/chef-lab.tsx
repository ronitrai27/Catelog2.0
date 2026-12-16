"use client";

import { useRef, useState } from "react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useAnimations } from "@/hooks/use-animations";
import { ChefMascot, type ChefMascotHandle } from "@/modules/space/components/chef-mascot/chef-mascot";

export function ChefLab() {
  const big = useRef<ChefMascotHandle>(null);
  const small = useRef<ChefMascotHandle>(null);
  const [hidden, setHidden] = useState(false);
  const [animated, setAnimated] = useAnimations();
  const { resolvedTheme, setTheme } = useTheme();
  const play = (a: "wave" | "hat" | "laptop") => {
    big.current?.play(a);
    small.current?.play(a);
  };
  return (
    <main className="flex h-full flex-col items-center overflow-y-auto bg-background px-6 py-6 text-foreground">
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button variant="outline" onClick={() => play("wave")}>Wave</Button>
        <Button variant="outline" onClick={() => play("hat")}>Hat</Button>
        <Button variant="outline" onClick={() => play("laptop")}>Laptop</Button>
        <Button variant="outline" onClick={() => setHidden((h) => !h)}>{hidden ? "Show" : "Hide"}</Button>
        <Button variant="outline" onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>Theme</Button>
        <span className="ml-2 flex items-center gap-2 text-sm">
          Load animations <Switch aria-label="Load animations" checked={animated} onCheckedChange={setAnimated} />
        </span>
      </div>
      <div className="relative mt-[380px] w-full max-w-3xl shrink-0">
        <ChefMascot ref={big} hidden={hidden} scale={120} className="left-1/2 -translate-x-1/2" />
        <div className="h-28 rounded-[40px] border border-border bg-background px-8 py-10 text-lg text-muted-foreground shadow-sm">
          Ask me anything
        </div>
      </div>
      <div className="relative mt-44 mb-10 w-full max-w-3xl shrink-0">
        <ChefMascot ref={small} hidden={hidden} scale={44} className="right-10" />
        <input
          placeholder="Real size: type here"
          className="h-12 w-full rounded-full border border-border bg-background px-6 text-sm shadow-sm outline-none"
        />
      </div>
    </main>
  );
}
