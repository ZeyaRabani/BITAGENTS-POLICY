// The AI translation layer. This is Gemini's ONLY job: turn a messy sentence
// into a structured tool call. It never decides what's allowed — it has no
// knowledge of tiers, approval, or the ledger. src/policy.js is the gatekeeper.
import { GoogleGenerativeAI } from "@google/generative-ai";
import { tools } from "./tools.js";

const functionDeclarations = Object.values(tools).map((t) => t.schema);

let modelPromise;
function getModel() {
  if (!modelPromise) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error(
        "GEMINI_API_KEY is not set. Add it to .env (see .env.example)."
      );
    }
    const genAI = new GoogleGenerativeAI(apiKey);
    modelPromise = genAI.getGenerativeModel({
      model: "gemini-3.8-flash",
      tools: [{ functionDeclarations }],
    });
  }
  return modelPromise;
}

// Returns { tool, args } or { tool: null } if the request doesn't map to
// anything in the registry — the harness treats that as BLOCKED_UNKNOWN_TOOL.
export async function translate(userMessage) {
  const model = getModel();
  const result = await model.generateContent(
    `You translate a user's request into a tool call. Only use the tools you've ` +
      `been given, and only their declared parameters — never assume a tool takes ` +
      `more options than its schema lists. If the request doesn't match any ` +
      `available tool, don't call anything. Never ask a clarifying question; call ` +
      `the closest matching tool directly.\n\n` +
      `User said: "${userMessage}"`
  );

  const calls = result.response.functionCalls();
  if (!calls || calls.length === 0) {
    return { tool: null, args: {}, raw: result.response.text() };
  }

  const [call] = calls;
  return { tool: call.name, args: call.args };
}
