/** Сумма денег в минимальных единицах валюты (центах), чтобы не терять точность на дробях. */
export class Money {
  constructor(
    readonly cents: number,
    readonly currency: string,
  ) {
    if (!Number.isSafeInteger(cents) || cents < 0) {
      throw new RangeError(
        `Money: сумма должна быть целым числом центов ≥ 0, получено ${cents}`,
      );
    }
  }

  isLessThan(other: Money): boolean {
    if (other.currency !== this.currency) {
      throw new TypeError(
        `Money: нельзя сравнить ${this.currency} и ${other.currency}`,
      );
    }
    return this.cents < other.cents;
  }

  /** Формат для русского интерфейса: «$1 099», копейки только если они есть («$19,99»). */
  format(): string {
    const digits = this.cents % 100 === 0 ? 0 : 2;
    const parts = new Intl.NumberFormat("ru-RU", {
      style: "currency",
      currency: this.currency,
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).formatToParts(this.cents / 100);
    const symbol =
      parts.find((part) => part.type === "currency")?.value ?? this.currency;
    const amount = parts
      .filter((part) => part.type !== "currency" && part.type !== "literal")
      .map((part) => part.value)
      .join("");
    return `${symbol}${amount}`;
  }
}
