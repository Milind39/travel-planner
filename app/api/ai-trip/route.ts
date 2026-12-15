// app/api/aitrip/route.ts
import { NextResponse } from "next/server";
import { auth } from "@clerk/nextjs/server";
import { GoogleGenerativeAI } from "@google/generative-ai";

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || "");

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 10;
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(userId: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(userId);
  if (!entry || now >= entry.resetAt) {
    rateLimitMap.set(userId, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_LIMIT_MAX) {
    return false;
  }
  entry.count += 1;
  return true;
}

export async function POST(req: Request) {
  try {
    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (!checkRateLimit(userId)) {
      return NextResponse.json(
        { error: "Too many requests. Please try again shortly." },
        { status: 429 }
      );
    }
    if (!process.env.GEMINI_API_KEY) {
      return NextResponse.json(
        { error: "AI service not configured" },
        { status: 503 }
      );
    }

    const body = await req.json();
    const destination = String(body?.destination ?? "").slice(0, 120).trim();
    const startDate = String(body?.startDate ?? "").slice(0, 40).trim();
    const endDate = String(body?.endDate ?? "").slice(0, 40).trim();
    const interests = String(body?.interests ?? "").slice(0, 300).trim();

    if (!destination || !startDate || !endDate) {
      return NextResponse.json(
        { error: "Missing required trip parameters" },
        { status: 400 }
      );
    }

    const prompt = `
    You are a travel planner.  
Respond ONLY with valid JSON and nothing else.  

The JSON must strictly follow this format:
{
  "destination": string,
  "startDate": string,
  "endDate": string,  
  "itinerary": [
    {
      "day": number,
      "title": string,       // MUST be a real, geocodable place name (e.g., Eiffel Tower, Louvre Museum)
      "activities": [
      "string",
        "string",
        "Budget: ...",
        "Local expenses: ..."]
    }
  ]
}

Important rules:
- Titles must be official place names that can be geocoded (e.g., "Eiffel Tower", "Louvre Museum", "Uluwatu Temple").  
- If multiple stops are included in one day, combine them using '&' (e.g., "Eiffel Tower & Louvre Museum").  
- Do NOT use vague titles like "Old Town", "City Museum", "Central Beach" unless they are the actual official name of the place.
- Give an Approx Budget Plan for that Particular 
- Each itinerary 'title' must be a single real place name only (no '&' combining multiple places).  
- If multiple stops are in a day, create separate itinerary items for each stop.
- Do NOT add arrival, check-in, or departure as itinerary items.
- The last two activity strings must always be "Budget: ..." and "Local expenses: ..." for that place.  
- Keep titles concise and activities relevant to the place.  
- Respond only with JSON, no extra text.  

Fill it for:
Destination: ${destination}  
Dates: ${startDate} to ${endDate}  
Interests: ${interests}

    `;

    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });
    const result = await model.generateContent(prompt);

    let planText = result.response.text() || "";

    // Remove code block markers and trim
    planText = planText.replace(/```(json)?/g, "").trim();

    // Attempt to extract JSON part if extra text exists
    const jsonMatch = planText.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error("No JSON object found in AI response");
    }

    const plan = JSON.parse(jsonMatch[0]);

    return NextResponse.json(plan);
  } catch (error) {
    console.error("Trip plan generation error:", error);
    return NextResponse.json(
      { error: "Failed to generate trip plan" },
      { status: 500 }
    );
  }
}
