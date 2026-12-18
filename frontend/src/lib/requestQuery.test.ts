import { describe, expect, it } from "vitest";
import { fetchKey, filterChips, filterQuery, pageSignature, withoutChip } from "./requestQuery";

const p = (s: string) => new URLSearchParams(s);

describe("request list query helpers", () => {
  it("ignores the preview param when deciding whether to refetch", () => {
    expect(fetchKey(p("status=open&preview=12"))).toBe(fetchKey(p("status=open")));
  });

  it("stores only filters, in a stable order, for saved views", () => {
    expect(filterQuery(p("view=board&priority=high&page=3&category=IT&preview=4"))).toBe("category=IT&priority=high");
    expect(filterQuery(p("priority=high&category=IT"))).toBe(filterQuery(p("category=IT&priority=high")));
  });

  it("builds one chip per filter and skips the default sort", () => {
    const chips = filterChips(p("q=vpn&status=open&status=on_hold&breached=true&sort=-created_at"), false);
    expect(chips.map((c) => c.label)).toEqual(["Search: “vpn”", "Open", "On hold", "SLA breached"]);
    expect(filterChips(p("status=open&sort=-priority"), true).map((c) => c.label)).toEqual(["Sort: Highest priority"]);
  });

  it("removes exactly one chip and resets the page", () => {
    const next = withoutChip(p("status=open&status=on_hold&page=2&category=HR"), { key: "status", value: "open", label: "Open" });
    expect(next.toString()).toBe("status=on_hold&category=HR");
  });

  it("changes the page signature when a row's version changes", () => {
    const a = pageSignature([{ id: 1, version: 1 }], 1);
    expect(pageSignature([{ id: 1, version: 2 }], 1)).not.toBe(a);
    expect(pageSignature([{ id: 1, version: 1 }], 1)).toBe(a);
  });
});
