import { describe, expect, it } from "vitest";
import type { Activity, ServiceRequest, Status } from "../api/types";
import { buildSteps } from "./requestViz";

const base = {
  created_at: "2026-12-01T09:00:00Z",
  resolved_at: null,
  closed_at: null,
} as unknown as ServiceRequest;

const req = (status: Status, extra: Partial<ServiceRequest> = {}) => ({ ...base, status, ...extra }) as ServiceRequest;
const changed = (to: Status, at: string) =>
  ({ action: "request.status_changed", details: { from: "open", to }, created_at: at }) as unknown as Activity;

const states = (r: ServiceRequest, a: Activity[] = []) => buildSteps(r, a).map((s) => `${s.label}:${s.state}`);

describe("buildSteps", () => {
  it("marks only the first step current for a new request", () => {
    expect(states(req("open"))).toEqual(["Submitted:current", "In progress:upcoming", "Resolved:upcoming", "Closed:upcoming"]);
  });

  it("shows on hold as a paused second step with its timestamp", () => {
    const steps = buildSteps(req("on_hold"), [changed("on_hold", "2026-12-02T10:00:00Z")]);
    expect(steps[1]).toMatchObject({ label: "On hold", state: "paused", time: "2026-12-02T10:00:00Z" });
    expect(steps[0].state).toBe("done");
  });

  it("completes every step once the request is closed", () => {
    expect(states(req("closed", { resolved_at: "2026-12-03T00:00:00Z", closed_at: "2026-12-04T00:00:00Z" }))).toEqual([
      "Submitted:done",
      "In progress:done",
      "Resolved:done",
      "Closed:done",
    ]);
  });

  it("shows a cancelled request as submitted then stopped", () => {
    expect(states(req("cancelled"), [changed("cancelled", "2026-12-02T00:00:00Z")])).toEqual(["Submitted:done", "Cancelled:stopped"]);
  });
});
