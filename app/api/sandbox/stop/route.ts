import { NextResponse } from "next/server";
import { Sandbox } from "@vercel/sandbox";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    const { sandboxName } = (await req.json()) as { sandboxName?: string };
    if (!sandboxName) {
      return NextResponse.json({ error: "sandboxName required" }, { status: 400 });
    }
    const sandbox = await Sandbox.get({ name: sandboxName, resume: false });
    await sandbox.stop();
    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
