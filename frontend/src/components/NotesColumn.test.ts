import { describe, expect, it } from "vitest";
import { stackCards } from "./NotesColumn";

describe("stackCards", () => {
  it("puts each card level with its passage when there's room", () => {
    expect(stackCards([0, 100, 300], [40, 40, 40], 8)).toEqual([0, 100, 300]);
  });

  it("moves a card down under the one above it, never above its passage", () => {
    // The second passage is 10 px under the first; the third far enough down to stay
    expect(stackCards([0, 10, 200], [60, 60, 40], 8)).toEqual([0, 68, 200]);
    // A run of cards pushes the next one down past its passage
    expect(stackCards([0, 10, 20], [50, 50, 50], 8)).toEqual([0, 58, 116]);
  });
});
