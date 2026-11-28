import { describe, expect, test } from "bun:test";
import {
  buildDocumentTemplate,
  Fast2SmsWhatsAppProvider,
  TwilioWhatsAppProvider,
  WhatsAppCloudApiProvider,
} from "../src/whatsapp.js";

function capture() {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchFn = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify({ messages: [{ id: "msg_1" }], sid: "sm_1" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  return { calls, fetchFn };
}

const document = {
  to: "+15551234567",
  body: "Your invoice is ready",
  mediaUrl: "https://docs.example.test/invoice.pdf",
  mediaType: "document" as const,
  filename: "invoice-2026.pdf",
};

describe("document messages with a visible filename", () => {
  test("builds a document-header template with body variables and buttons", () => {
    const built = buildDocumentTemplate({
      templateName: "invoice_issued_v1",
      documentUrl: "https://docs.example.test/invoice.pdf",
      filename: "/private/invoice-2026.pdf",
      bodyVariables: ["CO-2026-0001"],
      buttons: [{ subType: "url", index: 0, text: "https://pay.example.test/1" }],
    });
    expect(built).toEqual({
      templateName: "invoice_issued_v1",
      languageCode: "en_US",
      components: [
        {
          type: "header",
          parameters: [
            {
              type: "document",
              link: "https://docs.example.test/invoice.pdf",
              filename: "invoice-2026.pdf",
            },
          ],
        },
        { type: "body", parameters: [{ type: "text", text: "CO-2026-0001" }] },
        {
          type: "button",
          sub_type: "url",
          index: 0,
          parameters: [{ type: "text", text: "https://pay.example.test/1" }],
        },
      ],
    });
    expect(() => buildDocumentTemplate({ templateName: "", documentUrl: "x", filename: "y" })).toThrow();
  });

  test("Meta Cloud API sends the filename in the document object", async () => {
    const { calls, fetchFn } = capture();
    const provider = new WhatsAppCloudApiProvider({
      accessToken: "token",
      phoneNumberId: "123",
      fetchFn,
    });
    await provider.sendWhatsApp(document);
    const payload = JSON.parse(String(calls[0]?.init.body));
    expect(payload.document).toMatchObject({
      link: document.mediaUrl,
      filename: document.filename,
    });
  });

  test("Fast2SMS Meta-style endpoint sends the filename", async () => {
    const { calls, fetchFn } = capture();
    const provider = new Fast2SmsWhatsAppProvider({
      apiKey: "key",
      phoneNumberId: "123",
      fetchFn,
    });
    await provider.sendWhatsApp(document);
    const payload = JSON.parse(String(calls[0]?.init.body));
    expect(payload.document.filename).toBe(document.filename);
  });

  test("Twilio includes the filename in the message body", async () => {
    const { calls, fetchFn } = capture();
    const provider = new TwilioWhatsAppProvider({
      accountSid: "AC123",
      authToken: "token",
      from: "+15550000000",
      fetchFn,
    });
    await provider.sendWhatsApp(document);
    const body = new URLSearchParams(String(calls[0]?.init.body));
    expect(body.get("Body")).toContain(document.filename);
    expect(body.get("MediaUrl")).toBe(document.mediaUrl);
  });
});
