import { describe, expect, test } from "bun:test";
import { backoffDelayMs, classifyError } from "@cognivyn/types";
import { WhatsAppChannel, type WhatsAppProvider } from "../src/whatsapp.js";

class FailingProvider implements WhatsAppProvider {
  readonly name = "failing";
  calls = 0;
  constructor(private readonly error: Error) {}
  async sendWhatsApp(): Promise<{ messageId: string }> {
    this.calls += 1;
    throw this.error;
  }
}

describe("provider error classification and backoff (#53)", () => {
  test("classifies 4xx as permanent and 5xx/network as retryable", () => {
    expect(classifyError(new Error("WhatsApp Cloud API error: HTTP 400"))).toBe("permanent");
    expect(classifyError(Object.assign(new Error("bad request"), { status: 401 }))).toBe("permanent");
    expect(classifyError(new Error("provider failed HTTP 503"))).toBe("retryable");
    expect(classifyError(Object.assign(new Error("rate limited"), { statusCode: 429 }))).toBe("retryable");
    expect(classifyError(new TypeError("fetch failed"))).toBe("retryable");
    expect(classifyError(new Error("mock provider failure"))).toBe("retryable");
  });

  test("backoff is bounded, increasing with jitter", () => {
    const random = () => 0.5;
    expect(backoffDelayMs(0, { random })).toBe(187);
    expect(backoffDelayMs(1, { random })).toBe(375);
    expect(backoffDelayMs(2, { random })).toBe(750);
    expect(backoffDelayMs(20, { random, capMs: 1000 })).toBe(750);
  });

  test("does not retry a permanent error", async () => {
    const provider = new FailingProvider(new Error("HTTP 400 invalid template"));
    const channel = new WhatsAppChannel({ provider, retries: 3 });
    const result = await channel.send({ channel: "whatsapp", to: "+15551234567", body: "x" });
    expect(result.success).toBe(false);
    expect(result.retryable).toBe(false);
    expect(provider.calls).toBe(1);
  });

  test("backs off and retries a transient error", async () => {
    const provider = new FailingProvider(new Error("HTTP 500 upstream"));
    const channel = new WhatsAppChannel({ provider, retries: 2 });
    const result = await channel.send({ channel: "whatsapp", to: "+15551234567", body: "x" });
    expect(result.success).toBe(false);
    expect(result.retryable).toBe(true);
    expect(provider.calls).toBe(3);
  });
});
