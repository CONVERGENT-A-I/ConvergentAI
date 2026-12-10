import { NextResponse } from "next/server";

const EXPRESS_BACKEND =
  process.env.EXPRESS_BACKEND_URL ||
  `http://localhost:${process.env.BACKEND_PORT || "3001"}`;

export async function POST(request: Request) {
  try {
    const body = await request.json();

    const upstream = await fetch(`${EXPRESS_BACKEND}/api/get-token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    const data = await upstream.json();
    return NextResponse.json(data, { status: upstream.status });
  } catch (err) {
    const message = err instanceof Error ? err.message : "proxy error";
    console.error("[api/get-token proxy] Express backend unreachable:", message);
    return NextResponse.json(
      {
        error:
          "Cannot reach the Express backend. Make sure it is running (cd backend && npm run dev).",
      },
      { status: 502 },
    );
  }
}
