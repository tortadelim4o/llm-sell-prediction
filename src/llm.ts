import {
  getLlama,
  LlamaModel,
  LlamaContext,
  LlamaChatSession,
} from "node-llama-cpp";
import * as fs from "fs";
import * as path from "path";
import dotenv from "dotenv";
import { InferredPlan } from "./types";
dotenv.config();

let session: LlamaChatSession | null = null;

export async function getSession() {
  if (session) return session;
  const modelPath = process.env.LLM_MODEL_PATH!;
  if (!fs.existsSync(modelPath)) {
    throw new Error(`LLM model not found at ${modelPath}`);
  }

  const llama = await getLlama();
  const model = await llama.loadModel({
    modelPath: path.resolve(modelPath),
    gpuLayers: 0,
  });

  const contextSize = parseInt(process.env.LLM_CONTEXT_WINDOW || "2048");
  const ctx = await model.createContext({
    contextSize,
    batchSize: 1,
    threads: 2,
  });

  const sequence = ctx.getSequence();
  session = new LlamaChatSession({
    contextSequence: sequence,
    contextShift: {
      size: 256,
      strategy: "eraseFirstResponseAndKeepFirstSystem",
    },
  });
  return session;
}

export async function inferPlanFromProfile(
  profileSummary: string,
  userHints?: Partial<InferredPlan>
) {
  const s = await getSession();

  const system = `
You are a JSON API that returns forecasting configuration. You must respond with ONLY a valid JSON object.

REQUIRED RESPONSE FORMAT (return exactly this structure):
{
  "dateColumn": "data",
  "targetColumn": "vendas",
  "groupByColumn": null,
  "frequency": "M",
  "horizon": 12,
  "transformations": []
}

RULES:
- ALWAYS return valid JSON
- NO explanations, NO code examples, NO markdown
- Use "data" for date column, "vendas" for target column
- Use "M" for monthly frequency
- Use 12 for horizon
- Return null for groupByColumn
- Return empty array for transformations

CRITICAL: Your response must be ONLY the JSON object, nothing else.
`;

  const user = `Return the JSON configuration for this dataset.`;

  const res = await s.prompt(user, {
    maxTokens: parseInt(process.env.LLM_MAX_TOKENS || "256"),
    temperature: parseFloat(process.env.LLM_TEMPERATURE || "0.2"),
    evaluationPriority: 1,
    signal: undefined,
  });

  const text = res.trim();

  if (!text.trim().startsWith("{")) {
    return {
      dateColumn: "data",
      targetColumn: "vendas",
      groupByColumn: null,
      frequency: "M" as const,
      horizon: 12,
      transformations: [],
    };
  }

  let jsonText = text;

  if (text.includes("```")) {
    const jsonMatch = text.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/);
    if (jsonMatch) {
      jsonText = jsonMatch[1].trim();
    } else {
      jsonText = text.replace(/```json|```/g, "").trim();
    }
  }

  const jsonMatch = jsonText.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    jsonText = jsonMatch[0];
  }

  try {
    return JSON.parse(jsonText) as InferredPlan;
  } catch (error) {
    const hasDataColumn =
      profileSummary.toLowerCase().includes("data") ||
      profileSummary.toLowerCase().includes("date");
    const hasVendasColumn =
      profileSummary.toLowerCase().includes("vendas") ||
      profileSummary.toLowerCase().includes("sales");

    return {
      dateColumn: hasDataColumn ? "data" : "date",
      targetColumn: hasVendasColumn ? "vendas" : "value",
      groupByColumn: null,
      frequency: "M" as const,
      horizon: 12,
      transformations: [],
    };
  }
}
