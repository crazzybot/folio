// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import html from "../../../demo/guide/app/index.html?raw";
import steps from "../../../demo/guide/steps.json?raw";

// The guide's app (demo/guide/app/): one page, its script inline
const page = new DOMParser().parseFromString(html, "text/html");
const code = page.querySelector("script")?.textContent ?? "";

type Split = (total: number, people: number, cents: string) => number[];
let split: Split;

function fill(id: string, value: string): void {
  const input = document.getElementById(id) as HTMLInputElement;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
const shares = () => [...document.querySelectorAll("#shares li span")].map((s) => s.textContent);

beforeEach(() => {
  document.body.innerHTML = page.body.innerHTML;
  split = new Function(`${code}\nreturn split;`)() as Split;
});

describe("Split", () => {
  it("adds up to the total, whoever pays the cents left over", () => {
    for (const cents of ["spread", "first"]) {
      for (const total of [1, 19, 100, 5000, 9999, 123457]) {
        for (let people = 2; people <= 20; people++) {
          const each = split(total, people, cents);
          expect(each).toHaveLength(people);
          expect(each.reduce((sum, share) => sum + share, 0)).toBe(total);
        }
      }
    }
  });

  it("gives the example the spec has for each option", () => {
    const { options } = JSON.parse(steps) as { options: { cents: string; example: string }[] };
    for (const { cents, example } of options) {
      expect(example.match(/\d+\.\d\d/g)).toEqual(split(5000, 3, cents).map((share) => (share / 100).toFixed(2)));
    }
  });

  it("changes the amounts as you type, and says which field is out of range", () => {
    expect(shares()).toEqual(["16.67", "16.67", "16.66"]);
    fill("amount", "10,5");
    fill("people", "2");
    expect(shares()).toEqual(["5.25", "5.25"]);
    for (const [id, wrong] of [["people", "1"], ["people", "21"], ["people", "2.5"], ["people", ""], ["amount", "0"], ["amount", "1.234"], ["amount", "x"]] as const) {
      fill("amount", "10");
      fill("people", "2");
      fill(id, wrong);
      expect(document.getElementById("message")?.textContent).toMatch(id === "people" ? /^People/ : /^Total/);
      expect(shares()).toEqual([]);
    }
  });
});
