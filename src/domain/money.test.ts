import { describe, expect, it } from "vitest";
import { Money } from "./money";

// Intl для ru-RU разделяет тысячи неразрывным пробелом (U+00A0): на витрине это выглядит как «$1 099».
const NBSP = " ";

describe("Money", () => {
  describe("format()", () => {
    it("печатает целые доллары без копеек и с разделителем тысяч", () => {
      expect(new Money(109900, "USD").format()).toBe(`$1${NBSP}099`);
    });

    it("печатает копейки через запятую, если они есть", () => {
      expect(new Money(1999, "USD").format()).toBe("$19,99");
    });

    it("печатает суммы меньше тысячи и ноль", () => {
      expect(new Money(69900, "USD").format()).toBe("$699");
      expect(new Money(0, "USD").format()).toBe("$0");
    });

    it("печатает большие суммы", () => {
      expect(new Money(1234567800, "USD").format()).toBe(
        `$12${NBSP}345${NBSP}678`,
      );
    });
  });

  describe("конструктор", () => {
    it("отказывает на дробных центах", () => {
      expect(() => new Money(19.5, "USD")).toThrow(RangeError);
    });

    it("отказывает на отрицательных центах", () => {
      expect(() => new Money(-1, "USD")).toThrow(RangeError);
    });

    it("отказывает на небезопасно больших числах", () => {
      expect(() => new Money(Number.MAX_SAFE_INTEGER + 1, "USD")).toThrow(
        RangeError,
      );
    });
  });

  describe("isLessThan()", () => {
    it("сравнивает суммы в одной валюте", () => {
      expect(new Money(100, "USD").isLessThan(new Money(200, "USD"))).toBe(
        true,
      );
      expect(new Money(200, "USD").isLessThan(new Money(100, "USD"))).toBe(
        false,
      );
      expect(new Money(100, "USD").isLessThan(new Money(100, "USD"))).toBe(
        false,
      );
    });

    it("отказывает сравнивать разные валюты", () => {
      expect(() =>
        new Money(100, "USD").isLessThan(new Money(100, "EUR")),
      ).toThrow(/USD и EUR/);
    });
  });
});
