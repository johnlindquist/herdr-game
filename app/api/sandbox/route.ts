import { NextResponse } from "next/server";
import { provisionHerdrSandbox } from "@/lib/provision";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const result = await provisionHerdrSandbox();
    return NextResponse.json(result);
  } catch (err) {
    console.error("sandbox provisioning failed:", err);
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
