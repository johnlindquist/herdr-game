/**
 * Build a sandbox snapshot with herdr + the PTY bridge preinstalled,
 * so player sandboxes boot in seconds instead of minutes.
 *
 * Usage:  pnpm dlx tsx --env-file=.env.local scripts/create-snapshot.ts
 * Then set HERDR_SNAPSHOT_ID to the printed id (locally and on Vercel).
 */
import { Sandbox } from "@vercel/sandbox";
import { coldProvision, startBridge, BRIDGE_PORT } from "../lib/provision";

async function main() {
  console.log("creating base sandbox...");
  const sandbox = await Sandbox.create({
    runtime: "node24",
    timeout: 10 * 60 * 1000,
    ports: [BRIDGE_PORT],
  });
  console.log("sandbox:", sandbox.name);

  console.log("provisioning (herdr + bridge deps + playground)...");
  await coldProvision(sandbox);

  console.log("smoke-testing bridge...");
  const url = await startBridge(sandbox);
  const res = await fetch(`${url}/check`, { cache: "no-store" });
  const body = await res.json();
  if (!res.ok) throw new Error(`check endpoint failed: ${res.status}`);
  console.log("check endpoint:", JSON.stringify(body).slice(0, 200));

  console.log("snapshotting...");
  const snap = await sandbox.snapshot();
  console.log("\nHERDR_SNAPSHOT_ID=" + snap.snapshotId + "\n");

  await sandbox.stop();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
