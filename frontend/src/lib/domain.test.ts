import { describe, expect, it } from "vitest";
import { journalCsv, recipients, statusOf } from "./domain";
import { revisionSchema, sessionSchema } from "./types";
import type { Assignment, Snapshot } from "./types";

const assignment: Assignment = {
  id: "a1",
  person: "p1",
  document: "d1",
  revision: "1",
  due: "2026-12-10",
};
const state: Snapshot = {
  today: "2026-12-08",
  people: [
    {
      id: "p1",
      employeeNumber: "000001",
      name: '=HYPERLINK("bad")',
      login: "user",
      department: "Отдел",
      position: "Инженер",
      certificate: true,
    },
  ],
  documents: [
    {
      id: "d1",
      code: "ОТ-01",
      area: "Охрана труда",
      title: 'Документ; "Название"',
      revisions: ["1", "2"],
    },
  ],
  assignments: [assignment],
};

describe("assignment status", () => {
  it.each([
    ["2026-12-11", "overdue"],
    ["2026-12-10", "soon"],
    ["2026-12-07", "soon"],
    ["2026-12-06", "pending"],
  ])("classifies due date against %s", (today, status) =>
    expect(statusOf(assignment, today)).toBe(status),
  );
  it("keeps signed assignments signed after the due date", () =>
    expect(
      statusOf({ ...assignment, signed: "2026-12-08T09:00:00Z" }, "2027-01-01"),
    ).toBe("signed"));
});
describe("recipients", () => {
  it("does not reassign the same document revision", () =>
    expect(recipients(state, "d1", "1", ["p1"])).toEqual([]));
  it("allows a new revision", () =>
    expect(recipients(state, "d1", "2", ["p1"])).toHaveLength(1));
  it("excludes removed employees", () =>
    expect(
      recipients(
        {
          ...state,
          people: state.people.map((p) => ({ ...p, removed: true })),
        },
        "d1",
        "2",
        ["p1"],
      ),
    ).toEqual([]));
});
describe("CSV export", () => {
  it("escapes formulas, quotes and delimiters", () => {
    const csv = journalCsv(state, [assignment]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"\'=HYPERLINK(""bad"")"');
    expect(csv).toContain('"Документ; ""Название"""');
  });
});
describe("server contracts", () => {
  it("preserves string revisions and accepts numeric legacy revisions", () => {
    expect(revisionSchema.parse("01-А")).toBe("01-А");
    expect(revisionSchema.parse(2)).toBe("2");
  });
  it("rejects employee sessions without employee identity", () =>
    expect(sessionSchema.safeParse({ role: "employee" }).success).toBe(false));
});
