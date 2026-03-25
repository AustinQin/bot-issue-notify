import {
	env,
	createExecutionContext,
	waitOnExecutionContext,
	SELF,
} from "cloudflare:test";
import { describe, it, expect } from "vitest";
import worker from "../src/index";

// For now, you'll need to do something like this to get a correctly-typed
// `Request` to pass to `worker.fetch()`.
const IncomingRequest = Request<unknown, IncomingRequestCfProperties>;

describe("Hello World worker", () => {
	it("responds with Invalid payload for empty POST (unit style)", async () => {
		const request = new (Request as any)("http://example.com", {
			method: "POST",
			body: JSON.stringify({}),
			headers: { "Content-Type": "application/json" }
		});
		const ctx = createExecutionContext();
		const response = await (worker as any).fetch(request, env, ctx);
		await waitOnExecutionContext(ctx);
		expect(await response.text()).toBe("Invalid payload");
	});

	it("responds with Invalid payload for empty POST (integration style)", async () => {
		const response = await SELF.fetch("https://example.com", {
			method: "POST",
			body: JSON.stringify({}),
			headers: { "Content-Type": "application/json" }
		});
		expect(await response.text()).toBe("Invalid payload");
	});
});
