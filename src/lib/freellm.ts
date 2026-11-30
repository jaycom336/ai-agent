import OpenAI from "openai";

export function getFreeLLMClient() {
  if (!process.env.FREELLM_BASE_URL || !process.env.FREELLM_API_KEY) {
    throw new Error("FREELLM_BASE_URL / FREELLM_API_KEY belum di-set di .env.local");
  }
  return new OpenAI({
    baseURL: process.env.FREELLM_BASE_URL,
    apiKey: process.env.FREELLM_API_KEY,
  });
}

export const FREELLM_MODEL = process.env.FREELLM_MODEL ?? "gpt-oss-120b";
