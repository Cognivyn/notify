import { describe, expect, test } from "bun:test";
import {
  Fast2SmsWhatsAppProvider,
  orderTemplateVariables,
} from "../src/whatsapp.js";
import fixture from "./fixtures/fast2sms-simple.json";

function capture(response: unknown = fixture.response) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify(response), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  return { calls, fetchFn };
}

describe("Fast2SMS simple template API (#52)", () => {
  test("variable order is deterministic", () => {
    expect(orderTemplateVariables({ order: "b", alpha: "a" })).toBe("a|b");
    expect(orderTemplateVariables({ order: "b", alpha: "a" }, ["order", "alpha"])).toBe("b|a");
    expect(orderTemplateVariables(["x", "y"])).toBe("x|y");
    expect(orderTemplateVariables(undefined)).toBe("");
  });

  test("sends a redacted fixture-shaped GET request", async () => {
    const { calls, fetchFn } = capture();
    const provider = new Fast2SmsWhatsAppProvider({
      apiKey: "KEY_REDACTED",
      phoneNumberId: fixture.request.query.phone_number_id,
      mode: "simple",
      messageId: fixture.request.query.message_id,
      fetchFn,
    });
    const result = await provider.sendWhatsApp({
      to: `+${fixture.request.query.numbers}`,
      body: "Your invoice",
      templateName: fixture.request.query.message_id,
      mediaUrl: fixture.request.query.media_url,
      mediaType: "document",
      filename: fixture.request.query.document_filename,
      variables: { filename: "invoice-2026.pdf", orderRef: "CO-2026-0001" },
      variableOrder: ["orderRef", "filename"],
    });

    expect(result.messageId).toBe(fixture.response.request_id);
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe(fixture.request.path);
    expect(url.searchParams.get("variables_values")).toBe(
      fixture.request.query.variables_values,
    );
    expect(url.searchParams.get("document_filename")).toBe(fixture.request.query.document_filename);
    expect(url.searchParams.get("media_url")).toBe(fixture.request.query.media_url);
    expect(url.searchParams.get("authorization")).toBe("KEY_REDACTED");
  });

  test("surfaces provider errors and requires messageId", async () => {
    expect(
      () =>
        new Fast2SmsWhatsAppProvider({
          apiKey: "key",
          phoneNumberId: "123",
          mode: "simple",
        }),
    ).toThrow();

    const { fetchFn } = capture({ return: false, message: "invalid template" });
    const provider = new Fast2SmsWhatsAppProvider({
      apiKey: "key",
      phoneNumberId: "123",
      mode: "simple",
      messageId: "tpl",
      fetchFn,
    });
    expect(provider.sendWhatsApp({ to: "+15551234567", body: "x" })).rejects.toThrow(
      "invalid template",
    );
  });
});
