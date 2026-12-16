import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    ok: true,
    app: "atelier-capsule",
    runtime: "nextjs",
    vision: "on-device-clip-onnx",
  });
}
