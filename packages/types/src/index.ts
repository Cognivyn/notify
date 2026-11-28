export type ChannelType = "sms" | "email" | "whatsapp" | "push";

export interface NotificationPayload {
  channel: ChannelType;
  to: string;
  title?: string;
  body: string;
  data?: Record<string, unknown>;
}

export interface DeliveryResult {
  success: boolean;
  messageId?: string;
  channel: ChannelType;
  error?: string;
  /** False for permanent (4xx) errors that must not be retried. */
  retryable?: boolean;
}

export type ErrorKind = "retryable" | "permanent";

/** Retry 5xx/429/network failures; never retry 4xx validation or auth errors. */
export function classifyError(error: unknown): ErrorKind {
  const status = (error as { status?: number; statusCode?: number } | null)?.status ??
    (error as { statusCode?: number } | null)?.statusCode;
  const message = error instanceof Error ? error.message : String(error);
  const matched = /\b(4\d\d|5\d\d)\b/.exec(message);
  const code = status ?? (matched ? Number(matched[1]) : undefined);
  if (code !== undefined) return code >= 500 || code === 429 ? "retryable" : "permanent";
  // Unknown provider failures are treated as transient; only an explicit 4xx
  // (or a 4xx status field) is permanent.
  return "retryable";
}

/** Exponential backoff with full jitter, capped to avoid unbounded waits. */
export function backoffDelayMs(
  attempt: number,
  options: { baseMs?: number; capMs?: number; random?: () => number } = {},
): number {
  const base = options.baseMs ?? 250;
  const cap = options.capMs ?? 4000;
  const random = options.random ?? Math.random;
  const exponential = Math.min(cap, base * 2 ** Math.max(0, attempt));
  return Math.floor(exponential * (0.5 + random() * 0.5));
}

export interface ChannelAdapter {
  readonly channel: ChannelType;
  send(payload: NotificationPayload): Promise<DeliveryResult>;
}

export interface AuthCredentials {
  type: "apiKey" | "clientSecret" | "bearer" | "basic";
  apiKey?: string;
  clientId?: string;
  clientSecret?: string;
  token?: string;
}

export interface ProviderConfig {
  provider: string;
  channel: ChannelType;
  credentials: AuthCredentials;
  options?: Record<string, unknown>;
}
