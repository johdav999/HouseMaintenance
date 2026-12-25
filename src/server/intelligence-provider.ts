import { object } from "./workspace-validation";

type OnlineInput =
  | { type: "input_text"; text: string }
  | { type: "input_image"; image_url: string; detail: "auto" }
  | { type: "input_file"; filename: string; file_data: string };

function providerConfig(purpose: "assistant" | "document") {
  const key = process.env.OPENAI_API_KEY?.trim();
  const evidenceModel = process.env.OPENAI_EVIDENCE_MODEL?.trim();
  const model = purpose === "assistant" ? process.env.OPENAI_ASSISTANT_MODEL?.trim() || evidenceModel : evidenceModel;
  return key && model ? { key, model } : undefined;
}

export function onlineAvailable(purpose: "assistant" | "document") {
  return Boolean(providerConfig(purpose));
}

export async function onlineResult(
  purpose: "assistant" | "document",
  instructions: string,
  input: OnlineInput[],
  schema: object,
  maxOutputTokens: number,
  fetcher: typeof fetch = fetch,
) {
  const config = providerConfig(purpose);
  if (!config) throw new Error("Online assistance is unavailable.");
  const response = await fetcher("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { Authorization: `Bearer ${config.key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: config.model,
      store: false,
      instructions,
      input: [{ role: "user", content: input }],
      max_output_tokens: maxOutputTokens,
      text: { format: { type: "json_schema", name: `home_${purpose}`, strict: true, schema } },
    }),
    signal: AbortSignal.timeout(25_000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("Online assistance is unavailable.");
  const payload = object(await response.json());
  if (!Array.isArray(payload.output) || payload.status === "incomplete") throw new Error("Incomplete provider response.");
  const sections: string[] = [];
  for (const rawItem of payload.output) {
    const item = object(rawItem);
    if (item.type !== "message" || !Array.isArray(item.content)) continue;
    for (const rawContent of item.content) {
      const content = object(rawContent);
      if (content.type === "output_text" && typeof content.text === "string") sections.push(content.text);
    }
  }
  const result = sections.join("");
  if (!result || result.length > 32_000) throw new Error("Invalid provider response.");
  return object(JSON.parse(result));
}

export type { OnlineInput };
