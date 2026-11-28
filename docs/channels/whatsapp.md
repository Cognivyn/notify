# WhatsApp — Cloud API (Meta) / Twilio / Fast2SMS / Mock

The WhatsApp channel provides multi-provider messaging through the `WhatsAppProvider` adapter interface. Built-in providers include `MockWhatsAppProvider` (for testing/development), `WhatsAppCloudApiProvider` (Meta Graph API v21.0+), `TwilioWhatsAppProvider`, and `Fast2SmsWhatsAppProvider`.

## Quick start

### 1. Meta WhatsApp Cloud API (Recommended)

Official Meta WhatsApp Business Cloud API (Graph API v21.0+). Supports text messages with link previews, registered template messages with dynamic components, and media attachments.

```ts
import {
  WhatsAppChannel,
  WhatsAppCloudApiProvider,
  type WhatsAppMessage,
} from "@cognivyn/channels/whatsapp";

const channel = new WhatsAppChannel({
  provider: new WhatsAppCloudApiProvider({
    accessToken: process.env.WHATSAPP_ACCESS_TOKEN!,
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID!,
    apiVersion: "v21.0", // defaults to "v21.0"
  }),
  retries: 2,
});

// Text message
await channel.send({
  channel: "whatsapp",
  to: "+15551234567",
  body: "Hello from Cognivyn Notify!",
  previewUrl: true,
});

// Official Template message
await channel.send({
  channel: "whatsapp",
  to: "+15551234567",
  body: "",
  templateName: "order_update",
  languageCode: "en_US",
  components: [
    {
      type: "body",
      parameters: [{ type: "text", text: "Order #98765" }],
    },
  ],
});

// Media message (image, document, audio, video)
await channel.send({
  channel: "whatsapp",
  to: "+15551234567",
  body: "Your monthly invoice",
  mediaUrl: "https://example.com/invoice.pdf",
  mediaType: "document",
  filename: "invoice-2026.pdf", // visible on Meta/Fast2SMS document messages
});
```

For approved templates, `buildDocumentTemplate()` builds the document header (link + filename), body variables and buttons:

```ts
import { buildDocumentTemplate } from "@cognivyn/channels/whatsapp";

const { templateName, languageCode, components } = buildDocumentTemplate({
  templateName: "invoice_issued_v1",
  documentUrl: "https://example.com/invoice.pdf",
  filename: "invoice-2026.pdf",
  bodyVariables: ["CO-2026-0001"],
  buttons: [{ subType: "url", index: 0, text: "https://pay.example.test/1" }],
});
```

Fast2SMS has two WhatsApp modes:

- `mode: "meta"` (default) posts Meta-style JSON to `/dev/whatsapp/<apiVersion>/<phoneNumberId>/messages`.
- `mode: "simple"` uses the Fast2SMS GET template API `/dev/bulkV2?route=q&message_id=…&phone_number_id=…&numbers=…&variables_values=…`. `variables_values` is pipe-separated in explicit `variableOrder` (or sorted keys), and document messages add `media_url` and `document_filename`.

```ts
new Fast2SmsWhatsAppProvider({
  apiKey: process.env.FAST2SMS_API_KEY!,
  phoneNumberId: process.env.FAST2SMS_WA_NUMBER_ID!,
  mode: "simple",
  messageId: process.env.FAST2SMS_WA_TEMPLATE_ID!,
});
```

A redacted request/response fixture is in `packages/channels/test/fixtures/fast2sms-simple.json`. Both modes must be verified against the live API during rollout with a test number; the fixture itself contains no real credentials or phone numbers.

### 2. Twilio WhatsApp

Twilio Programmable Messaging API for WhatsApp. Automatically handles the `whatsapp:` URI prefix for both `To` and `From` numbers and HTTP Basic auth.

```ts
import { WhatsAppChannel, TwilioWhatsAppProvider } from "@cognivyn/channels/whatsapp";

const channel = new WhatsAppChannel({
  provider: new TwilioWhatsAppProvider({
    accountSid: process.env.TWILIO_ACCOUNT_SID!,
    authToken: process.env.TWILIO_AUTH_TOKEN!,
    from: process.env.TWILIO_WHATSAPP_FROM!, // e.g. "+14155238886" or "whatsapp:+14155238886"
  }),
  retries: 2,
});

await channel.send({
  channel: "whatsapp",
  to: "+15551234567",
  body: "Hello via Twilio WhatsApp!",
  mediaUrl: "https://example.com/logo.png",
});
```

### 3. Fast2SMS WhatsApp

Fast2SMS uses the API key directly in the `Authorization` header and supports Meta-compatible text, media, and template messages. The default API version is `v26.0` and can be overridden.

```ts
import { WhatsAppChannel, Fast2SmsWhatsAppProvider } from "@cognivyn/channels/whatsapp";

const channel = new WhatsAppChannel({
  provider: new Fast2SmsWhatsAppProvider({
    apiKey: process.env.FAST2SMS_API_KEY!,
    phoneNumberId: process.env.FAST2SMS_WHATSAPP_PHONE_NUMBER_ID!,
    apiVersion: "v26.0",
  }),
});

await channel.send({
  channel: "whatsapp",
  to: "+919876543210",
  body: "Hello from Fast2SMS WhatsApp!",
  previewUrl: true,
});

await channel.send({
  channel: "whatsapp",
  to: "+919876543210",
  body: "",
  templateName: "order_update",
  languageCode: "en_US",
  components: [
    {
      type: "body",
      parameters: [{ type: "text", text: "Order #98765" }],
    },
  ],
});
```

Session text and media messages can only be sent within 24 hours of the customer's last reply. Use approved templates for messages outside that window. Both `+919876543210` and `whatsapp:+919876543210` destinations are normalized before sending.

### 4. Mock Provider (Testing & Development)

```ts
import { WhatsAppChannel, MockWhatsAppProvider } from "@cognivyn/channels/whatsapp";

const channel = new WhatsAppChannel(new MockWhatsAppProvider());
await channel.send({
  channel: "whatsapp",
  to: "+15551234567",
  body: "Test message",
});
```

## Template Interpolation

For simple inline templating without registered Meta templates, you can supply `template` with `{{body}}`:

```ts
await channel.send({
  channel: "whatsapp",
  to: "+15551234567",
  body: "Your code is 456789",
  template: "Security Notice: {{body}}. Do not share this with anyone.",
});
```

## Validation & Security

- Phone numbers are validated against the E.164 specification (`^\+[1-9]\d{7,14}$`).
- Media URLs must use `http` or `https` protocols and are sanitized against CRLF header injection.
- Template interpolation prevents RegExp replacement pattern injection ($&, $`, etc.).
