import {
  backoffDelayMs,
  classifyError,
  type ChannelAdapter,
  type DeliveryResult,
  type NotificationPayload,
} from "@cognivyn/types";

export type WhatsAppMediaType = "image" | "document" | "audio" | "video" | "text";

export interface WhatsAppTemplateComponent {
  type: "header" | "body" | "button";
  parameters: Array<{
    type: "text" | "currency" | "date_time" | "image" | "document" | "video";
    text?: string;
    [key: string]: unknown;
  }>;
  sub_type?: string;
  index?: number;
}

export interface WhatsAppMessage extends NotificationPayload {
  template?: string;
  mediaUrl?: string;
  mediaType?: WhatsAppMediaType;
  /** Visible filename for a document message or document header. */
  filename?: string;
  templateName?: string;
  languageCode?: string;
  components?: WhatsAppTemplateComponent[];
  previewUrl?: boolean;
  /** Variables for the Fast2SMS simple template API. */
  variables?: Record<string, string> | string[];
  /** Explicit DLT variable order; otherwise object keys are sorted. */
  variableOrder?: string[];
}

export interface WhatsAppSendOptions {
  to: string;
  body: string;
  mediaUrl?: string;
  mediaType?: WhatsAppMediaType;
  filename?: string;
  templateName?: string;
  languageCode?: string;
  components?: WhatsAppTemplateComponent[];
  previewUrl?: boolean;
  /** Variables for the Fast2SMS simple template API. */
  variables?: Record<string, string> | string[];
  /** Explicit DLT variable order; otherwise object keys are sorted. */
  variableOrder?: string[];
}

export interface DocumentTemplateInput {
  readonly templateName: string;
  readonly languageCode?: string;
  readonly documentUrl: string;
  readonly filename: string;
  readonly bodyVariables?: readonly string[];
  readonly buttons?: ReadonlyArray<{ subType: string; index: number; text: string }>;
}

/**
 * Build an approved template message whose header is a document with a visible
 * filename. Kept generic so the Commerce notifications API owns the actual
 * document templates (ADR-0013).
 */
export function buildDocumentTemplate(input: DocumentTemplateInput): {
  templateName: string;
  languageCode: string;
  components: WhatsAppTemplateComponent[];
} {
  if (!input.templateName.trim()) throw new Error("templateName required");
  if (!input.filename.trim()) throw new Error("filename required");
  // Only a safe basename is exposed to the customer; no paths or CRLF.
  const filename = input.filename.split(/[\\/]/).pop()!.replace(/[\r\n]/g, "").slice(0, 255);
  const components: WhatsAppTemplateComponent[] = [
    {
      type: "header",
      parameters: [{ type: "document", link: input.documentUrl, filename }],
    },
  ];
  if (input.bodyVariables && input.bodyVariables.length > 0) {
    components.push({
      type: "body",
      parameters: input.bodyVariables.map((text) => ({ type: "text", text })),
    });
  }
  for (const button of input.buttons ?? []) {
    components.push({
      type: "button",
      sub_type: button.subType,
      index: button.index,
      parameters: [{ type: "text", text: button.text }],
    });
  }
  return {
    templateName: input.templateName,
    languageCode: input.languageCode ?? "en_US",
    components,
  };
}

export interface WhatsAppProvider {
  readonly name: string;
  sendWhatsApp(msg: WhatsAppSendOptions): Promise<{ messageId: string }>;
}

export class MockWhatsAppProvider implements WhatsAppProvider {
  readonly name = "mock";
  sent: Array<WhatsAppSendOptions> = [];
  failNext = false;

  async sendWhatsApp(msg: WhatsAppSendOptions) {
    if (this.failNext) {
      this.failNext = false;
      throw new Error("mock whatsapp failure");
    }
    this.sent.push(msg);
    return { messageId: `wa-mock-${this.sent.length}` };
  }
}

export interface WhatsAppCloudApiOptions {
  accessToken: string;
  phoneNumberId: string;
  apiVersion?: string;
  fetchFn?: typeof fetch;
}

/**
 * Meta WhatsApp Business Cloud API provider (Graph API v21.0+).
 * Zero external dependencies, supports text, media, and template messages.
 */
export class WhatsAppCloudApiProvider implements WhatsAppProvider {
  readonly name = "cloudapi";
  private accessToken: string;
  private phoneNumberId: string;
  private apiVersion: string;
  private fetchFn: typeof fetch;

  constructor(options: WhatsAppCloudApiOptions) {
    if (!options.accessToken) throw new Error("WhatsApp Cloud API accessToken required");
    if (!options.phoneNumberId) throw new Error("WhatsApp Cloud API phoneNumberId required");
    this.accessToken = options.accessToken;
    this.phoneNumberId = options.phoneNumberId;
    this.apiVersion = options.apiVersion ?? "v21.0";
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async sendWhatsApp(msg: WhatsAppSendOptions): Promise<{ messageId: string }> {
    const digits = msg.to.replace(/^\+/, "");
    const url = `https://graph.facebook.com/${this.apiVersion}/${this.phoneNumberId}/messages`;

    let payload: Record<string, unknown>;

    if (msg.templateName) {
      payload = {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: digits,
        type: "template",
        template: {
          name: msg.templateName,
          language: { code: msg.languageCode ?? "en_US" },
          ...(msg.components && msg.components.length > 0 ? { components: msg.components } : {}),
        },
      };
    } else if (msg.mediaUrl) {
      const mediaType = msg.mediaType ?? "image";
      payload = {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: digits,
        type: mediaType,
        [mediaType]: {
          link: msg.mediaUrl,
          ...(mediaType === "document" && msg.filename ? { filename: msg.filename } : {}),
          ...(mediaType !== "audio" && msg.body ? { caption: msg.body } : {}),
        },
      };
    } else {
      payload = {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: digits,
        type: "text",
        text: {
          body: msg.body,
          preview_url: msg.previewUrl ?? false,
        },
      };
    }

    const res = await this.fetchFn(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      let detail = `WhatsApp Cloud API error: ${res.status}`;
      try {
        const errJson = (await res.json()) as { error?: { message?: string } };
        if (errJson?.error?.message) {
          detail = `WhatsApp Cloud API error: ${errJson.error.message}`;
        }
      } catch {
        // use default status message
      }
      throw new Error(detail);
    }

    const data = (await res.json()) as { messages?: Array<{ id: string }> };
    const messageId = data?.messages?.[0]?.id ?? `wa-cloud-${Date.now()}`;
    return { messageId };
  }
}

export interface Fast2SmsWhatsAppOptions {
  apiKey: string;
  phoneNumberId: string;
  apiVersion?: string;
  /** Meta-style JSON endpoint (default) or Fast2SMS simple GET template API. */
  mode?: "meta" | "simple";
  /** DLT template message id required in simple mode. */
  messageId?: string;
  fetchFn?: typeof fetch;
}

/** Deterministic pipe-separated variable values for the DLT simple API. */
export function orderTemplateVariables(
  variables: Record<string, string> | string[] | undefined,
  order?: readonly string[],
): string {
  if (!variables) return "";
  if (Array.isArray(variables)) return variables.join("|");
  const keys = order?.length
    ? [...order]
    : Object.keys(variables).sort((a, b) => a.localeCompare(b));
  return keys.map((key) => variables[key] ?? "").join("|");
}

export class Fast2SmsWhatsAppProvider implements WhatsAppProvider {
  readonly name = "fast2sms";
  private apiKey: string;
  private phoneNumberId: string;
  private apiVersion: string;
  private mode: "meta" | "simple";
  private messageId: string;
  private fetchFn: typeof fetch;

  constructor(options: Fast2SmsWhatsAppOptions) {
    if (!options.apiKey?.trim()) throw new Error("Fast2SMS apiKey required");
    const phoneNumberId = options.phoneNumberId?.trim();
    if (!phoneNumberId || !/^\d+$/.test(phoneNumberId)) {
      throw new Error("Fast2SMS WhatsApp phoneNumberId must be numeric");
    }
    const apiVersion = options.apiVersion ?? "v26.0";
    if (!/^v\d+\.\d+$/.test(apiVersion)) {
      throw new Error("Fast2SMS WhatsApp apiVersion must match vN.N");
    }
    this.mode = options.mode ?? "meta";
    this.messageId = (options.messageId ?? "").trim();
    if (this.mode === "simple" && !this.messageId) {
      throw new Error("Fast2SMS simple mode requires messageId");
    }
    this.apiKey = options.apiKey;
    this.phoneNumberId = phoneNumberId;
    this.apiVersion = apiVersion;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async sendWhatsApp(msg: WhatsAppSendOptions): Promise<{ messageId: string }> {
    const digits = msg.to.replace(/^whatsapp:/, "").replace(/^\+/, "");

    if (this.mode === "simple") {
      const params = new URLSearchParams({
        authorization: this.apiKey,
        route: "q",
        message_id: this.messageId,
        phone_number_id: this.phoneNumberId,
        numbers: digits,
        variables_values: orderTemplateVariables(msg.variables, msg.variableOrder),
      });
      if (msg.mediaUrl) params.set("media_url", msg.mediaUrl);
      if (msg.mediaType === "document" && msg.filename) {
        params.set("document_filename", msg.filename);
      }
      const res = await this.fetchFn(`https://www.fast2sms.com/dev/bulkV2?${params.toString()}`, {
        method: "GET",
        headers: { Authorization: this.apiKey },
      });
      const data = (await res.json().catch(() => null)) as {
        message?: string;
        return?: boolean;
        request_id?: string;
      } | null;
      if (!res.ok || data?.return === false) {
        throw new Error(`Fast2SMS WhatsApp simple error: ${data?.message ?? `HTTP ${res.status}`}`);
      }
      return { messageId: data?.request_id ?? `wa-fast2sms-simple-${Date.now()}` };
    }

    const url = `https://www.fast2sms.com/dev/whatsapp/${this.apiVersion}/${this.phoneNumberId}/messages`;
    let payload: Record<string, unknown>;

    if (msg.templateName) {
      payload = {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: digits,
        type: "template",
        template: {
          name: msg.templateName,
          language: { code: msg.languageCode ?? "en_US" },
          ...(msg.components && msg.components.length > 0 ? { components: msg.components } : {}),
        },
      };
    } else if (msg.mediaUrl && msg.mediaType !== "text") {
      const mediaType = msg.mediaType ?? "image";
      payload = {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: digits,
        type: mediaType,
        [mediaType]: {
          link: msg.mediaUrl,
          ...(mediaType === "document" && msg.filename ? { filename: msg.filename } : {}),
          ...(mediaType !== "audio" && msg.body ? { caption: msg.body } : {}),
        },
      };
    } else {
      payload = {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: digits,
        type: "text",
        text: {
          body: msg.body,
          preview_url: msg.previewUrl ?? false,
        },
      };
    }

    const res = await this.fetchFn(url, {
      method: "POST",
      headers: {
        Authorization: this.apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const data = (await res.json().catch(() => null)) as {
      error?: { message?: string };
      messages?: Array<{ id?: string }>;
    } | null;

    if (!res.ok || data?.error) {
      const detail = data?.error?.message ?? `HTTP ${res.status}`;
      throw new Error(`Fast2SMS WhatsApp error: ${detail}`);
    }
    if (!data) throw new Error("Fast2SMS WhatsApp error: invalid JSON response");
    return { messageId: data.messages?.[0]?.id ?? `wa-fast2sms-${Date.now()}` };
  }
}

export interface TwilioWhatsAppOptions {
  accountSid: string;
  authToken: string;
  from: string;
  fetchFn?: typeof fetch;
}

/**
 * Twilio WhatsApp provider using Programmable Messaging API.
 * Automatically handles `whatsapp:` prefixing and HTTP Basic auth.
 */
export class TwilioWhatsAppProvider implements WhatsAppProvider {
  readonly name = "twilio";
  private accountSid: string;
  private authToken: string;
  private from: string;
  private fetchFn: typeof fetch;

  constructor(options: TwilioWhatsAppOptions) {
    if (!options.accountSid) throw new Error("Twilio accountSid required");
    if (!/^[a-zA-Z0-9_-]+$/.test(options.accountSid)) {
      throw new Error("Twilio accountSid contains illegal characters");
    }
    if (!options.authToken) throw new Error("Twilio authToken required");
    if (!options.from) throw new Error("Twilio from number required");
    this.accountSid = options.accountSid;
    this.authToken = options.authToken;
    this.from = options.from.startsWith("whatsapp:") ? options.from : `whatsapp:${options.from}`;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async sendWhatsApp(msg: WhatsAppSendOptions): Promise<{ messageId: string }> {
    const to = msg.to.startsWith("whatsapp:") ? msg.to : `whatsapp:${msg.to}`;
    const url = `https://api.twilio.com/2010-04-01/Accounts/${this.accountSid}/Messages.json`;
    const auth = Buffer.from(`${this.accountSid}:${this.authToken}`).toString("base64");

    const params = new URLSearchParams({
      To: to,
      From: this.from,
      Body:
        msg.filename && msg.mediaType === "document"
          ? `${msg.body}\nDocument: ${msg.filename}`
          : msg.body,
    });
    if (msg.mediaUrl) {
      params.set("MediaUrl", msg.mediaUrl);
    }

    const res = await this.fetchFn(url, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    });

    if (!res.ok) {
      throw new Error(`Twilio WhatsApp error: ${res.status}`);
    }

    const data = (await res.json()) as { sid?: string };
    return { messageId: data.sid ?? "twilio-wa-unknown" };
  }
}

const ALLOWED_MEDIA = new Set(["image", "document", "audio", "video", "text"]);

export function validateWhatsApp(msg: WhatsAppMessage): void {
  if (!/^\+[1-9]\d{7,14}$/.test(msg.to.replace(/^whatsapp:/, ""))) {
    throw new Error(`Invalid phone: ${msg.to}`);
  }
  if (!msg.body?.trim() && !msg.template && !msg.templateName) {
    throw new Error("body, template, or templateName required");
  }
  const mt = (msg.mediaType ?? "text") as string;
  if (!ALLOWED_MEDIA.has(mt)) throw new Error(`Unsupported media type: ${mt}`);
  if (msg.mediaUrl) {
    if (!/^https?:\/\/[^\s$.?#].[^\s]*$/i.test(msg.mediaUrl) || /[\r\n\0]/.test(msg.mediaUrl)) {
      throw new Error("mediaUrl must be a valid http(s) URL");
    }
  }
}

export interface WhatsAppChannelOptions {
  provider?: WhatsAppProvider;
  retries?: number;
}

export class WhatsAppChannel implements ChannelAdapter {
  readonly channel = "whatsapp" as const;
  private provider: WhatsAppProvider;
  private retries: number;

  constructor(optsOrProvider?: WhatsAppChannelOptions | WhatsAppProvider) {
    if (optsOrProvider && "sendWhatsApp" in optsOrProvider) {
      this.provider = optsOrProvider;
      this.retries = 1;
    } else {
      const opts = optsOrProvider as WhatsAppChannelOptions | undefined;
      this.provider = opts?.provider ?? new MockWhatsAppProvider();
      this.retries = opts?.retries ?? 1;
    }
  }

  get providerName(): string {
    return this.provider.name;
  }

  async send(payload: NotificationPayload | WhatsAppMessage): Promise<DeliveryResult> {
    try {
      const msg = payload as WhatsAppMessage;
      validateWhatsApp(msg);
      const rawBody = msg.body ?? "";
      const body = msg.template ? msg.template.replaceAll("{{body}}", () => rawBody) : rawBody;

      const sendOptions: WhatsAppSendOptions = {
        to: msg.to,
        body,
        mediaUrl: msg.mediaUrl,
        mediaType: msg.mediaType,
        templateName: msg.templateName ?? (payload.data?.templateName as string | undefined),
        languageCode: msg.languageCode ?? (payload.data?.languageCode as string | undefined),
        components:
          msg.components ?? (payload.data?.components as WhatsAppTemplateComponent[] | undefined),
        previewUrl: msg.previewUrl ?? (payload.data?.previewUrl as boolean | undefined),
      };

      let lastErr = "";
      for (let attempt = 0; attempt <= this.retries; attempt++) {
        try {
          const { messageId } = await this.provider.sendWhatsApp(sendOptions);
          return { success: true, channel: "whatsapp", messageId };
        } catch (e) {
          lastErr = e instanceof Error ? e.message : String(e);
          const retryable = classifyError(e) === "retryable";
          if (!retryable || attempt === this.retries) {
            return { success: false, channel: "whatsapp", error: lastErr, retryable };
          }
          await new Promise((resolve) => setTimeout(resolve, backoffDelayMs(attempt)));
        }
      }
      return { success: false, channel: "whatsapp", error: lastErr, retryable: false };
    } catch (e) {
      return {
        success: false,
        channel: "whatsapp",
        error: e instanceof Error ? e.message : String(e),
      };
    }
  }
}
