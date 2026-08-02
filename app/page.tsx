"use client";

import dynamic from "next/dynamic";

const Game = dynamic(() => import("@/components/game"), {
  ssr: false,
  loading: () => (
    <main className="flex min-h-screen w-full items-center justify-center bg-[#0b0e14] font-mono text-emerald-300">
      loading…
    </main>
  ),
});

export default function Home() {
  return <Game />;
}
