import { describe, expect, it } from "vitest";
import { feeAmountInPhp, generateJournals } from "@/lib/calculations/journals";
import type { ExpenseTransaction, FeeRecord, IncomeTransaction } from "@/types";

describe("journal generation", () => {
  const income: IncomeTransaction = {
    id: "inc1",
    paymentDate: "2024-07-04",
    clientName: "Nocturne",
    description: "Key Visual",
    orderNumber: "000058",
    currency: "PHP",
    grossAmount: "49657.00",
    paymentMethod: "bank_transfer",
    netReceived: "49657.00",
    phpTaxValuation: "49657.00",
    phpValuationRate: null,
    phpValuationSource: null,
    needsReview: false,
    reviewReasons: [],
    createdAt: "",
    updatedAt: "",
  };

  const fees: FeeRecord[] = [
    {
      id: "f1",
      transactionId: "inc1",
      transactionType: "income",
      feeType: "paypal",
      amount: "10.00",
      currency: "PHP",
      calculationMethod: "manual",
      estimated: false,
      overridden: true,
      createdAt: "",
      updatedAt: "",
    },
    {
      id: "f2",
      transactionId: "inc1",
      transactionType: "income",
      feeType: "vgen",
      amount: "5.00",
      currency: "PHP",
      calculationMethod: "manual",
      estimated: false,
      overridden: true,
      createdAt: "",
      updatedAt: "",
    },
  ];

  const expense: ExpenseTransaction = {
    id: "exp1",
    paymentDate: "2024-07-20",
    payee: "Art Store",
    description: "Brushes",
    category: "tools_brushes",
    currency: "PHP",
    amount: "1500.00",
    paymentMethod: "gcash",
    referenceNumber: "R-1",
    createdAt: "",
    updatedAt: "",
  };

  it("builds CRJ with service revenue and cash", () => {
    const j = generateJournals({
      incomes: [income],
      expenses: [],
      conversions: [],
      fees: [],
      year: 2024,
      quarter: 3,
    });
    expect(j.crj).toHaveLength(1);
    expect(j.crj[0]?.serviceRevenue).toBe("49657.00");
    expect(j.crj[0]?.cash).toBe("49657.00");
  });

  it("categorizes CDJ tools and sets cash equal to fee columns", () => {
    const j = generateJournals({
      incomes: [income],
      expenses: [expense],
      conversions: [],
      fees,
      year: 2024,
      quarter: 3,
    });
    const tools = j.cdj.find((e) => e.sourceId === "exp1");
    expect(tools?.toolsBrush).toBe("1500.00");
    const feeRow = j.cdj.find((e) => e.sourceType === "income_fees");
    expect(feeRow?.paypalFee).toBe("10.00");
    expect(feeRow?.vgenPartnerFee).toBe("5.00");
    expect(feeRow?.cash).toBe("15.00");
  });

  it("converts foreign PayPal/VGen fees to PHP using valuation rate", () => {
    const foreign: IncomeTransaction = {
      ...income,
      id: "inc-usd",
      currency: "USD",
      grossAmount: "100.00",
      netReceived: "90.50",
      phpTaxValuation: "5600.00",
      phpValuationRate: "56.000000",
      phpValuationSource: "Bulk update · user rate 56.000000",
      orderNumber: "000099",
    };
    const usdFees: FeeRecord[] = [
      {
        id: "f-pp",
        transactionId: "inc-usd",
        transactionType: "income",
        feeType: "paypal",
        amount: "4.70",
        currency: "USD",
        calculationMethod: "auto",
        estimated: true,
        overridden: false,
        createdAt: "",
        updatedAt: "",
      },
      {
        id: "f-vg",
        transactionId: "inc-usd",
        transactionType: "income",
        feeType: "vgen",
        amount: "5.00",
        currency: "USD",
        calculationMethod: "auto",
        estimated: true,
        overridden: false,
        createdAt: "",
        updatedAt: "",
      },
    ];
    const j = generateJournals({
      incomes: [foreign],
      expenses: [],
      conversions: [],
      fees: usdFees,
      year: 2024,
      quarter: 3,
    });
    const feeRow = j.cdj.find((e) => e.sourceType === "income_fees");
    expect(feeRow?.paypalFee).toBe("263.20"); // 4.70 × 56
    expect(feeRow?.vgenPartnerFee).toBe("280.00"); // 5.00 × 56
    expect(feeRow?.cash).toBe("543.20");
    expect(feeRow?.flags).toEqual([]);

    const glFees = j.gl.filter((e) => e.sourceId === "inc-usd");
    expect(glFees.some((e) => e.account === "PayPal Fee" && e.debit === "263.20")).toBe(
      true,
    );
    expect(glFees.some((e) => e.account === "Partner Fee" && e.debit === "280.00")).toBe(
      true,
    );
    expect(glFees.some((e) => e.account === "Cash" && e.credit === "543.20")).toBe(true);
  });

  it("scales fees from phpTaxValuation when rate is absent", () => {
    const foreign: IncomeTransaction = {
      ...income,
      id: "inc-eur",
      currency: "EUR",
      grossAmount: "200.00",
      netReceived: "180.00",
      phpTaxValuation: "12000.00",
      phpValuationRate: null,
      orderNumber: "000100",
    };
    expect(feeAmountInPhp("10.00", foreign, false)).toBe("600.00");
  });

  it("maps PayPal Fee expense category to CDJ and GL PayPal Fee", () => {
    const paypalExpense: ExpenseTransaction = {
      ...expense,
      id: "exp-paypal",
      payee: "PayPal",
      description: "Transaction fee",
      category: "paypal_fee",
      amount: "25.50",
      referenceNumber: "PP-1",
    };
    const j = generateJournals({
      incomes: [],
      expenses: [paypalExpense],
      conversions: [],
      fees: [],
      year: 2024,
      quarter: 3,
    });
    const cdj = j.cdj.find((e) => e.sourceId === "exp-paypal");
    expect(cdj?.paypalFee).toBe("25.50");
    expect(
      j.gl.some(
        (e) =>
          e.sourceId === "exp-paypal" &&
          e.account === "PayPal Fee" &&
          e.debit === "25.50",
      ),
    ).toBe(true);
  });

  it("links GL entries to source transactions with debit/credit pairs", () => {
    const j = generateJournals({
      incomes: [income],
      expenses: [expense],
      conversions: [],
      fees: [],
      year: 2024,
      quarter: 3,
    });
    const revenue = j.gl.filter((e) => e.sourceId === "inc1");
    expect(revenue.some((e) => e.account === "Service Revenue" && e.credit === "49657.00")).toBe(
      true,
    );
    expect(revenue.some((e) => e.account === "Cash" && e.debit === "49657.00")).toBe(
      true,
    );
  });

  it("flags missing PHP valuation instead of inventing amounts", () => {
    const foreign: IncomeTransaction = {
      ...income,
      id: "inc2",
      currency: "USD",
      grossAmount: "100.00",
      netReceived: "90.00",
      phpTaxValuation: null,
      needsReview: true,
    };
    const j = generateJournals({
      incomes: [foreign],
      expenses: [],
      conversions: [],
      fees: [],
      year: 2024,
      quarter: 3,
    });
    expect(j.crj[0]?.flags).toContain("missing_php_valuation");
    expect(j.crj[0]?.cash).toBeNull();
  });

  it("keeps original fee amounts and skips GL when PHP valuation is missing", () => {
    const foreign: IncomeTransaction = {
      ...income,
      id: "inc3",
      currency: "USD",
      grossAmount: "100.00",
      netReceived: "90.00",
      phpTaxValuation: null,
      phpValuationRate: null,
      orderNumber: "000101",
      needsReview: true,
    };
    const usdFees: FeeRecord[] = [
      {
        id: "f3",
        transactionId: "inc3",
        transactionType: "income",
        feeType: "paypal",
        amount: "4.70",
        currency: "USD",
        calculationMethod: "auto",
        estimated: true,
        overridden: false,
        createdAt: "",
        updatedAt: "",
      },
    ];
    const j = generateJournals({
      incomes: [foreign],
      expenses: [],
      conversions: [],
      fees: usdFees,
      year: 2024,
      quarter: 3,
    });
    const feeRow = j.cdj.find((e) => e.sourceType === "income_fees");
    expect(feeRow?.paypalFee).toBe("4.70");
    expect(feeRow?.cash).toBe("4.70");
    expect(feeRow?.flags).toContain("missing_php_valuation");
    expect(j.gl.filter((e) => e.sourceId === "inc3")).toHaveLength(0);
  });

  it("flags unmapped conversions", () => {
    const j = generateJournals({
      incomes: [],
      expenses: [],
      conversions: [
        {
          id: "c1",
          conversionDate: "2024-08-01",
          sourceCurrency: "USD",
          sourceAmount: "50.00",
          destinationCurrency: "PHP",
          destinationAmount: "2800.00",
          exchangeRate: "56",
          conversionFee: "0",
          conversionFeeCurrency: "USD",
          feeTreatment: "from_source",
          referenceNumber: null,
          needsReview: false,
          reviewReasons: [],
          createdAt: "",
          updatedAt: "",
        },
      ],
      fees: [],
      year: 2024,
      quarter: 3,
    });
    expect(j.flags.some((f) => f.flag === "unmapped_conversion")).toBe(true);
  });
});
