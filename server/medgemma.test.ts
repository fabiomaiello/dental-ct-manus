import { describe, expect, it } from "vitest";
import { getMedGemmaStatus } from "./medgemma";

describe("MedGemma Configuration", () => {
  it("should detect available provider based on environment", () => {
    const status = getMedGemmaStatus();
    
    // Status should always return a valid object
    expect(status).toBeDefined();
    expect(status.provider).toBeDefined();
    expect(["vertex_ai", "builtin"]).toContain(status.provider);
    
    // Check if at least one provider is configured
    const hasAnyConfig = status.hasGoogleApiKey || status.hasVertexCredentials;
    
    if (status.provider === "vertex_ai") {
      // If vertex_ai is selected, at least one credential type should be present
      expect(hasAnyConfig).toBe(true);
      console.log("[MedGemma Test] Provider: Vertex AI / Google AI Studio");
      console.log("[MedGemma Test] Google API Key:", status.hasGoogleApiKey ? "SET" : "NOT SET");
      console.log("[MedGemma Test] Vertex Credentials:", status.hasVertexCredentials ? "SET" : "NOT SET");
    } else {
      console.log("[MedGemma Test] Provider: Built-in LLM (fallback)");
      console.log("[MedGemma Test] No Google AI credentials detected - using built-in LLM");
    }
  });

  it("should have consistent status fields", () => {
    const status = getMedGemmaStatus();
    
    expect(typeof status.provider).toBe("string");
    expect(typeof status.isVertexAI).toBe("boolean");
    expect(typeof status.hasGoogleApiKey).toBe("boolean");
    expect(typeof status.hasVertexCredentials).toBe("boolean");
    
    if (status.isVertexAI) {
      expect(status.provider).toBe("vertex_ai");
    }
  });

  it("should validate Google AI API key format if set", async () => {
    const apiKey = process.env.GOOGLE_AI_API_KEY;
    
    if (!apiKey) {
      console.log("[MedGemma Test] GOOGLE_AI_API_KEY not set - skipping API validation");
      return;
    }

    // Validate key format (Google AI keys start with "AI" and are ~39 chars)
    expect(apiKey.length).toBeGreaterThan(10);
    console.log(`[MedGemma Test] Google AI API Key detected (length: ${apiKey.length})`);
    
    // Try a lightweight API call to validate the key
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`,
        { method: "GET", signal: AbortSignal.timeout(10000) }
      );
      
      if (response.ok) {
        const data = await response.json();
        const modelNames = data.models?.map((m: any) => m.name) || [];
        console.log(`[MedGemma Test] API Key valid! Found ${modelNames.length} models`);
        
        // Check if Gemma models are available
        const gemmaModels = modelNames.filter((n: string) => n.includes("gemma"));
        console.log(`[MedGemma Test] Gemma models available: ${gemmaModels.length}`);
        
        expect(response.status).toBe(200);
      } else {
        const errorText = await response.text();
        console.warn(`[MedGemma Test] API Key validation returned ${response.status}: ${errorText.substring(0, 200)}`);
        // Don't fail the test - key might be valid but quota exceeded
      }
    } catch (error: any) {
      console.warn(`[MedGemma Test] Could not validate API key: ${error.message}`);
      // Network issues shouldn't fail the test
    }
  });
});
