// Names and params of all Money screens.
// The host app merges it into its own param list:
//   export type MainStackParamList = { ...existing screens } & MoneyParamList;
import type { MoneyTransaction } from "../hooks/moneyShared";

export type MoneyParamList = {
  MoneyManagement: undefined; // entry screen
  MoneyDashboard: undefined;
  MoneyAdd: { type?: "expense" | "income" | "transfer" } | undefined;
  MoneyList: undefined;
  MoneyDetail: MoneyTransaction;
  MoneyEdit: MoneyTransaction;
  MoneyAccounts: undefined;
  MoneyAccountForm: { accountId?: string } | undefined;
  MoneyRecurring: undefined;
  MoneyRecurringForm: { itemId?: string } | undefined;
  MoneyForecast: undefined;
  MoneyPreferences: undefined;
  MoneyInvestments: undefined;
  MoneyHoldingForm: undefined;
  MoneyHoldingDetail: { holdingId: string };
  MoneyDebts: undefined;
  MoneyDebtForm: { debtId?: string } | undefined;
  MoneyDebtPlanner: undefined;
};

// Screens that open without params (home shortcuts)
export type MoneyNoParamScreen = {
  [K in keyof MoneyParamList]: undefined extends MoneyParamList[K] ? K : never;
}[keyof MoneyParamList];
