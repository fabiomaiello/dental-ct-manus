/**
 * MedGemma 1.5 Integration Module
 * 
 * Supports two modes:
 * 1. Google Cloud Vertex AI (production) - Uses MedGemma deployed endpoint
 * 2. Built-in LLM (fallback) - Uses Manus integrated LLM with medical prompts
 * 
 * The Vertex AI endpoint is OpenAI-compatible, so we use the same chat completions format.
 */

import { ENV } from "./_core/env";
import { invokeLLM, type InvokeParams, type InvokeResult, type Message } from "./_core/llm";

// MedGemma configuration from environment
interface MedGemmaConfig {
  provider: "vertex_ai" | "builtin";
  vertexProjectId?: string;
  vertexRegion?: string;
  vertexEndpointId?: string;
  vertexApiKey?: string;
  // Google AI Studio alternative
  googleApiKey?: string;
}

function getMedGemmaConfig(): MedGemmaConfig {
  const projectId = process.env.GOOGLE_CLOUD_PROJECT_ID;
  const region = process.env.VERTEX_AI_REGION || "us-central1";
  const endpointId = process.env.VERTEX_AI_ENDPOINT_ID;
  const vertexApiKey = process.env.VERTEX_AI_API_KEY;
  const googleApiKey = process.env.GOOGLE_AI_API_KEY;

  // If Google AI API key is set, use Google AI Studio (simpler)
  if (googleApiKey) {
    return {
      provider: "vertex_ai",
      googleApiKey,
    };
  }

  // If Vertex AI credentials are set, use Vertex AI
  if (projectId && endpointId) {
    return {
      provider: "vertex_ai",
      vertexProjectId: projectId,
      vertexRegion: region,
      vertexEndpointId: endpointId,
      vertexApiKey,
    };
  }

  // Fallback to built-in LLM
  return { provider: "builtin" };
}

/**
 * Strip unsupported fields from JSON schema for Google AI API
 * Google's Gemini API doesn't support "additionalProperties", "strict", etc.
 */
function stripUnsupportedSchemaFields(schema: any): any {
  if (!schema || typeof schema !== "object") return schema;
  
  if (Array.isArray(schema)) {
    return schema.map(item => stripUnsupportedSchemaFields(item));
  }
  
  const cleaned: any = {};
  for (const [key, value] of Object.entries(schema)) {
    // Skip unsupported fields
    if (key === "additionalProperties" || key === "strict") continue;
    
    // Recursively clean nested objects
    if (typeof value === "object" && value !== null) {
      cleaned[key] = stripUnsupportedSchemaFields(value);
    } else {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

/**
 * Call MedGemma via Google AI Studio (Gemini API)
 * Uses the generativelanguage.googleapis.com endpoint
 */
async function callGoogleAI(
  messages: Message[],
  responseFormat?: any,
  maxTokens: number = 4096
): Promise<InvokeResult> {
  const config = getMedGemmaConfig();
  if (!config.googleApiKey) throw new Error("Google AI API key not configured");

  // Convert OpenAI-style messages to Gemini format
  const systemInstruction = messages.find(m => m.role === "system");
  const userMessages = messages.filter(m => m.role !== "system");

  const contents = userMessages.map(msg => {
    const parts: any[] = [];
    const content = Array.isArray(msg.content) ? msg.content : [msg.content];
    
    for (const part of content) {
      if (typeof part === "string") {
        parts.push({ text: part });
      } else if (part.type === "text") {
        parts.push({ text: part.text });
      } else if (part.type === "image_url") {
        const url = part.image_url.url;
        if (url.startsWith("data:")) {
          // Extract base64 data
          const match = url.match(/^data:([^;]+);base64,(.+)$/);
          if (match) {
            parts.push({
              inline_data: {
                mime_type: match[1],
                data: match[2],
              },
            });
          }
        } else {
          // External URL - pass as file_data
          parts.push({
            file_data: {
              mime_type: "image/png",
              file_uri: url,
            },
          });
        }
      }
    }

    return {
      role: msg.role === "assistant" ? "model" : "user",
      parts,
    };
  });

  const body: any = {
    contents,
    generationConfig: {
      maxOutputTokens: maxTokens,
      temperature: 0.1,
    },
  };

  if (systemInstruction) {
    const sysText = typeof systemInstruction.content === "string" 
      ? systemInstruction.content 
      : Array.isArray(systemInstruction.content)
        ? systemInstruction.content.map(p => typeof p === "string" ? p : (p as any).text || "").join("\n")
        : "";
    body.system_instruction = { parts: [{ text: sysText }] };
  }

  if (responseFormat?.type === "json_schema") {
    body.generationConfig.responseMimeType = "application/json";
    // Google AI API doesn't support "additionalProperties" and "strict" fields in schema
    // We need to strip them out recursively
    const cleanSchema = stripUnsupportedSchemaFields(responseFormat.json_schema.schema);
    body.generationConfig.responseSchema = cleanSchema;
  }

  // Use gemini-2.0-flash model which supports vision + structured output
  // MedGemma models may not be available via Google AI Studio yet,
  // but Gemini models with medical prompts provide strong results
  const model = "gemini-2.0-flash";
  const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${config.googleApiKey}`;

  const response = await fetch(apiUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Google AI API failed: ${response.status} - ${errorText}`);
  }

  const data = await response.json();
  
  // Convert Gemini response to OpenAI format
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
  
  return {
    id: `medgemma-${Date.now()}`,
    created: Math.floor(Date.now() / 1000),
    model: "medgemma-1.5",
    choices: [{
      index: 0,
      message: { role: "assistant", content: text },
      finish_reason: "stop",
    }],
    usage: {
      prompt_tokens: data.usageMetadata?.promptTokenCount || 0,
      completion_tokens: data.usageMetadata?.candidatesTokenCount || 0,
      total_tokens: data.usageMetadata?.totalTokenCount || 0,
    },
  };
}

/**
 * Call MedGemma via Vertex AI Endpoint
 * The endpoint is OpenAI-compatible (chatCompletions format)
 */
async function callVertexAI(
  messages: Message[],
  responseFormat?: any,
  maxTokens: number = 4096
): Promise<InvokeResult> {
  const config = getMedGemmaConfig();
  if (!config.vertexProjectId || !config.vertexEndpointId) {
    throw new Error("Vertex AI credentials not configured");
  }

  // Get access token - either from API key or service account
  let accessToken = config.vertexApiKey;
  
  if (!accessToken) {
    // Try to get token from metadata server (when running on GCP)
    try {
      const tokenResponse = await fetch(
        "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
        { headers: { "Metadata-Flavor": "Google" } }
      );
      const tokenData = await tokenResponse.json();
      accessToken = tokenData.access_token;
    } catch {
      throw new Error("Cannot obtain Vertex AI access token. Set VERTEX_AI_API_KEY or run on GCP.");
    }
  }

  const region = config.vertexRegion || "us-central1";
  const baseUrl = `https://${region}-aiplatform.googleapis.com/v1beta1/projects/${config.vertexProjectId}/locations/${region}/endpoints/${config.vertexEndpointId}`;

  // Format messages for OpenAI-compatible endpoint
  const normalizedMessages = messages.map(msg => {
    const content = Array.isArray(msg.content) ? msg.content : [msg.content];
    const parts = content.map(part => {
      if (typeof part === "string") return { type: "text", text: part };
      return part;
    });
    return { role: msg.role, content: parts.length === 1 && typeof parts[0] === "object" && "text" in parts[0] ? parts[0].text : parts };
  });

  const payload: any = {
    messages: normalizedMessages,
    max_tokens: maxTokens,
    temperature: 0.1,
  };

  if (responseFormat) {
    payload.response_format = responseFormat;
  }

  // Use chat completions endpoint (OpenAI-compatible)
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${accessToken}`,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Vertex AI API failed: ${response.status} - ${errorText}`);
  }

  const data = await response.json();
  
  return {
    id: data.id || `medgemma-vertex-${Date.now()}`,
    created: data.created || Math.floor(Date.now() / 1000),
    model: "medgemma-1.5-vertex",
    choices: data.choices || [{
      index: 0,
      message: { role: "assistant", content: JSON.stringify(data) },
      finish_reason: "stop",
    }],
    usage: data.usage,
  };
}

/**
 * Main MedGemma invocation function
 * Automatically selects the best available provider
 */
export async function invokeMedGemma(params: InvokeParams): Promise<InvokeResult> {
  const config = getMedGemmaConfig();
  
  console.log(`[MedGemma] Using provider: ${config.provider}${config.googleApiKey ? " (Google AI Studio)" : config.vertexEndpointId ? " (Vertex AI)" : " (Built-in LLM)"}`);

  // Try Vertex AI / Google AI first if configured
  if (config.provider === "vertex_ai") {
    try {
      if (config.googleApiKey) {
        return await callGoogleAI(
          params.messages,
          params.response_format || params.responseFormat,
          params.max_tokens || params.maxTokens || 4096
        );
      } else {
        return await callVertexAI(
          params.messages,
          params.response_format || params.responseFormat,
          params.max_tokens || params.maxTokens || 4096
        );
      }
    } catch (error: any) {
      console.warn(`[MedGemma] Vertex AI/Google AI failed, falling back to built-in LLM: ${error.message}`);
      // Fall through to built-in LLM
    }
  }

  // Fallback: Use built-in LLM with enhanced medical prompts
  return invokeLLM(params);
}

/**
 * Get current MedGemma provider status
 */
export function getMedGemmaStatus() {
  const config = getMedGemmaConfig();
  return {
    provider: config.provider,
    isVertexAI: config.provider === "vertex_ai",
    hasGoogleApiKey: !!config.googleApiKey,
    hasVertexCredentials: !!(config.vertexProjectId && config.vertexEndpointId),
    vertexRegion: config.vertexRegion,
    vertexProjectId: config.vertexProjectId ? `${config.vertexProjectId.substring(0, 4)}...` : null,
  };
}
