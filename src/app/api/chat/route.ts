import { getFreeLLMClient, FREELLM_MODEL } from "@/lib/freellm";
import { NextRequest, NextResponse } from "next/server";

const requestMap = new Map<string, { count: number; resetTime: number }>();
const RATE_LIMIT_WINDOW = 60 * 1000;
const RATE_LIMIT_MAX = 30;

function checkRateLimit(ip: string): boolean {
  const now = Date.now();
  const record = requestMap.get(ip);
  if (!record || now > record.resetTime) {
    requestMap.set(ip, { count: 1, resetTime: now + RATE_LIMIT_WINDOW });
    return true;
  }
  if (record.count >= RATE_LIMIT_MAX) return false;
  record.count++;
  return true;
}

function validateMessages(messages: any): boolean {
  if (!messages || !Array.isArray(messages)) return false;
  if (messages.length === 0 || messages.length > 50) return false;
  for (const msg of messages) {
    if (!msg || typeof msg.role !== "string") return false;
    if (!["user", "assistant", "system"].includes(msg.role)) return false;
    // Allow content to be string or array (multimodal)
    if (typeof msg.content === "string") {
      if (msg.content.length > 4000) return false;
    } else if (Array.isArray(msg.content)) {
      // Multimodal content - validate each part
      for (const part of msg.content) {
        if (part.type === "text" && typeof part.text === "string") {
          if (part.text.length > 4000) return false;
        } else if (part.type === "image_url" && part.image_url?.url) {
          // Validate image URL format (data URL or https)
          const url = part.image_url.url;
          if (!(url.startsWith("data:image/") || url.startsWith("https://"))) return false;
        } else {
          return false;
        }
      }
    } else {
      return false;
    }
  }
  return true;
}

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    console.log("[API/CHAT] Request received");
    console.log("[API/CHAT] FREELLM_BASE_URL:", process.env.FREELLM_BASE_URL);
    console.log("[API/CHAT] FREELLM_API_KEY:", process.env.FREELLM_API_KEY ? "SET" : "NOT SET");
    console.log("[API/CHAT] FREELLM_MODEL:", process.env.FREELLM_MODEL);

    const forwarded = req.headers.get("x-forwarded-for");
    const ip = forwarded ? forwarded.split(",")[0].trim() : "unknown";
    if (!checkRateLimit(ip)) {
      return NextResponse.json(
        { error: "Terlalu banyak request. Coba lagi dalam 1 menit." },
        { status: 429 }
      );
    }

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }

    if (!body.messages || !Array.isArray(body.messages) || !validateMessages(body.messages)) {
      return NextResponse.json(
        { error: "Format pesan tidak valid" },
        { status: 400 }
      );
    }

    const model = body.model ?? FREELLM_MODEL;

    const safeMessages = body.messages
      .filter((m: any) => m.role === "user" || m.role === "assistant")
      .slice(-20);

    const messagesWithSystem = [
      {
        role: "system",
        content: `Kamu adalah the x, asisten AI yang dibuat oleh Fajar Wijaya.
Jika ditanya siapa pembuatmu, jawab: "Nama saya the x. Saya dirancang dan dikembangkan oleh Fajar Wijaya."
Balas dalam bahasa Indonesia kecuali diminta sebaliknya. Gunakan markdown untuk memformat jawaban yang lebih baik. Jaga jawaban singkat dan to the point.`,
      },
      ...safeMessages,
    ];

    const client = getFreeLLMClient();
    console.log("[API/CHAT] Connecting to:", process.env.FREELLM_BASE_URL, "model:", model);
    const stream = await client.chat.completions.create({
      model: model,
      messages: messagesWithSystem as any,
      temperature: 0.7,
      max_tokens: 4096,
      stream: true,
    });

    const encoder = new TextEncoder();
    const readable = new ReadableStream({
      async start(controller) {
        try {
          for await (const chunk of stream) {
            const delta = chunk.choices[0]?.delta?.content ?? "";
            if (delta) {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify({ content: delta })}\n\n`));
            }
          }
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        } catch (err: any) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: err.message })}\n\n`));
        } finally {
          controller.close();
        }
      },
    });

    return new Response(readable, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        "Connection": "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (err: any) {
    console.error("[API/CHAT] Error:", err);
    return NextResponse.json(
      { error: err.message ?? "Internal Server Error" },
      { status: 500 }
    );
  }
}