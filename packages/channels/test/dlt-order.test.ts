import { describe, expect, test } from "bun:test";
import { Fast2SmsSmsProvider, orderDltVariables, SmsChannel } from "../src/sms.js";

function capture() {
  const calls: string[] = [];
  const fetchFn = (async (_url: string, init: RequestInit) => {
    calls.push(String(init.body));
    return new Response(JSON.stringify({ return: true, request_id: "req_1" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  return { calls, fetchFn };
}

describe("Fast2SMS DLT variable ordering (#54)", () => {
  test("sorted by key by default, explicit order wins", () => {
    const variables = { zeta: "2", alpha: "1" };
    expect(orderDltVariables(variables)).toBe("2|1");
    expect(orderDltVariables(variables, ["zeta", "alpha"])).toBe("2|1");
    expect(orderDltVariables(undefined)).toBe("");
  });

  test("provider sends deterministic variables_values", async () => {
    const { calls, fetchFn } = capture();
    const provider = new Fast2SmsSmsProvider({
      apiKey: "key",
      route: "dlt",
      templateId: "TPL",
      senderId: "COGNIV",
      entityId: "ENT",
      fetchFn,
    });
    await provider.sendSms("+15551234567", "ignored", {
      templateId: "TPL",
      variables: { zeta: "2", alpha: "1" },
    });
    const body = JSON.parse(calls[0]!) as Record<string, string>;
    expect(body.variables_values).toBe("2|1");
  });

  test("channel propagates the explicit order", async () => {
    const { calls, fetchFn } = capture();
    const channel = new SmsChannel({
      provider: new Fast2SmsSmsProvider({
        apiKey: "key",
        route: "dlt",
        templateId: "TPL",
        senderId: "COGNIV",
        fetchFn,
      }),
      retries: 0,
    });
    await channel.send({
      channel: "sms",
      to: "+15551234567",
      body: "ignored",
      templateId: "TPL",
      variables: { zeta: "2", alpha: "1" },
      variableOrder: ["alpha", "zeta"],
    } as never);
    const body = JSON.parse(calls[0]!) as Record<string, string>;
    expect(body.variables_values).toBe("1|2");
  });
});
