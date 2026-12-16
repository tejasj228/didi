import { NextResponse } from "next/server";
import { matches, occasions, outfits, weather } from "../../../lib/engine";

export async function POST(request) {
  try {
    const body = await request.json();
    const items = Array.isArray(body?.items) ? body.items : [];
    const o = occasions.includes(body?.occasion) ? body.occasion : "Casual";
    const w = weather.includes(body?.weather) ? body.weather : "Mild";
    const anchor = typeof body?.anchor === "string" ? body.anchor : "";
    const focusId = typeof body?.focusId === "string" ? body.focusId : "";

    const result = outfits(items, o, w, anchor);
    const focusItem = items.find((p) => p.id === (focusId || anchor)) || items[0];
    const pairings = focusItem ? matches(focusItem, items, o).slice(0, 4) : [];

    return NextResponse.json({
      ...result,
      pairings,
    });
  } catch {
    return NextResponse.json(
      { error: "Invalid styling request payload" },
      { status: 400 },
    );
  }
}
