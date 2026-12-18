import { describe, expect, it } from "vitest";
import { buildQuery } from "../api/client";
import type { SlaState } from "../api/types";
import { formatDuration, slaSummary } from "./format";

const base: SlaState = {
  response_due_at: "",
  resolution_due_at: "",
  response_breached: false,
  resolution_breached: false,
  at_risk: false,
  remaining_minutes: 300,
};

describe("formatDuration", () => {
  it("formats minutes, hours and days", () => {
    expect(formatDuration(45)).toBe("45m");
    expect(formatDuration(125)).toBe("2h 5m");
    expect(formatDuration(3000)).toBe("2d 2h");
    expect(formatDuration(-90)).toBe("1h 30m");
  });
});

describe("slaSummary", () => {
  it("is good with time left when on track", () => {
    expect(slaSummary(base, "open")).toEqual({ level: "good", label: "5h 0m left" });
  });
  it("warns when at risk", () => {
    expect(slaSummary({ ...base, at_risk: true }, "in_progress").level).toBe("warning");
  });
  it("is critical when overdue", () => {
    const s = slaSummary({ ...base, resolution_breached: true, remaining_minutes: -120 }, "open");
    expect(s).toEqual({ level: "critical", label: "Overdue 2h 0m" });
  });
  it("reports met/late for finished requests and n/a for cancelled", () => {
    expect(slaSummary({ ...base, remaining_minutes: null }, "closed").label).toBe("Met");
    expect(slaSummary({ ...base, resolution_breached: true, remaining_minutes: null }, "resolved").label).toBe("Resolved late");
    expect(slaSummary(base, "cancelled").level).toBe("neutral");
  });
});

describe("buildQuery", () => {
  it("drops empty values and repeats arrays", () => {
    expect(buildQuery({ a: 1, b: "", c: false, d: undefined, s: ["open", "closed"], t: true })).toBe(
      "?a=1&s=open&s=closed&t=true",
    );
    expect(buildQuery({})).toBe("");
  });
});
