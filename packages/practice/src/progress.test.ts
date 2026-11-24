import { describe, expect, it } from "vitest";
import { DEFAULT_READER, EMPTY, fromStored, renameReader, toStored } from "./progress";

describe("stored progress", () => {
  it("starts one reader at Grades 9–12 when nothing usable was stored", () => {
    for (const nothing of [null, undefined, "text", 7, {}, { state: null }]) expect(fromStored(nothing)).toEqual({ ...EMPTY, ...DEFAULT_READER });
  });

  it("reads back what it wrote, and writes only the fields that are kept", () => {
    const state = { ...EMPTY, ...DEFAULT_READER, band: "college" as const, points: 12, readerName: "Maya", extra: () => undefined };
    const stored = JSON.parse(JSON.stringify(toStored(state)));
    expect(stored.version).toBe(2);
    expect(Object.keys(stored.state).sort()).toEqual(["band", "history", "others", "points", "readerId", "readerName", "streak", "words"]);
    expect(fromStored(stored)).toEqual({ ...EMPTY, ...DEFAULT_READER, band: "college", points: 12, readerName: "Maya" });
  });

  it("gives progress stored before there were readers one reader, and drops a level that isn't one", () => {
    expect(fromStored({ version: 1, state: { band: "6-8", points: 3 } })).toMatchObject({ band: "6-8", points: 3, readerId: "reader-1", readerName: "Reader", others: {} });
    expect(fromStored({ version: 2, state: { band: "grade-3", readerName: "Sam" } })).toMatchObject({ band: "9-12", readerName: "Sam" });
  });

  it("keeps a reader's name when the new one is blank", () => {
    const state = { ...EMPTY, ...DEFAULT_READER };
    expect(renameReader(state, "   ")).toBe(state);
    expect(renameReader(state, "  Andy   Solomon ").readerName).toBe("Andy Solomon");
  });
});
