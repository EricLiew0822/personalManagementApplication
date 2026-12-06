// Recurring income and bills (allowance, salary, rent, phone…)
// "Mark as paid" creates a transaction (isRecurring = true, excluded from ADS) and advances the due date
// Delete is a soft delete (active = false) so past transactions can still find it
import React, { useState } from "react";
import { View } from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Text } from "react-native-rapi-ui";
import { Ionicons } from "@expo/vector-icons";
import { MoneyParamList } from "../types/moneyNavigation";
import { useMoney } from "../hooks/MoneyProvider";
import {
  Button,
  Badge,
  Card,
  EmptyState,
  IconButton,
  InfoRow,
  LoadingView,
  MoneyScreen,
  Muted,
  SectionTitle,
  styles as ui,
  useMoneyColors,
} from "../components/MoneyUI";
import {
  RecurringItem,
  confirmAction,
  errorText,
  formatSen,
  longDate,
  shortDate,
} from "../hooks/moneyShared";
import { deactivateRecurring, markRecurringPaid } from "../hooks/moneyData";
import { describeSchedule } from "../engines/recurring";

export default function MoneyRecurring({
  navigation,
}: NativeStackScreenProps<MoneyParamList, "MoneyRecurring">) {
  const money = useMoney();
  const c = useMoneyColors();
  const [busyId, setBusyId] = useState<string | null>(null);

  const incomes = money.recurring.filter((r) => r.kind === "income");
  const bills = money.recurring.filter((r) => r.kind === "bill");

  const monthlyTotal = (items: RecurringItem[]) =>
    items.reduce((s, r) => {
      if (r.frequency === "monthly") return s + r.amountSen;
      if (r.frequency === "weekly") return s + Math.round((r.amountSen * 52) / 12);
      return s;
    }, 0);

  const pay = (item: RecurringItem) => {
    const isPlan = item.source === "debtPlan";
    const verb = item.kind === "income" ? "received" : "paid";
    confirmAction(
      `Mark as ${verb}?`,
      `${item.title} ${formatSen(item.amountSen)} will be recorded today in ${money.accountName(
        item.accountId,
      )}.${isPlan ? " The payment will be split across your debts using your repayment plan." : ""}`,
      async () => {
        if (!money.user) return;
        setBusyId(item.key);
        try {
          await markRecurringPaid(money.uid, money.user, item, {
            date: money.today,
            plan: money.plan,
            debts: money.debts,
          });
        } catch (error) {
          alert(`Failed: ${errorText(error)}`);
        } finally {
          setBusyId(null);
        }
      },
      item.kind === "income" ? "Mark as received" : "Mark as paid",
    );
  };

  const remove = (item: RecurringItem) => {
    if (item.source === "debtPlan") {
      alert("This bill comes from your debt repayment plan. Cancel the plan in Debt planner instead.");
      return;
    }
    confirmAction(
      "Delete recurring item?",
      `"${item.title}" will no longer appear in your forecast. Past transactions are kept.`,
      async () => {
        try {
          await deactivateRecurring(money.uid, item.key);
        } catch (error) {
          alert(errorText(error));
        }
      },
    );
  };

  const renderItem = (item: RecurringItem) => {
    const overdue = item.nextDueDate < money.today;
    const dueToday = item.nextDueDate === money.today;
    const color = item.kind === "income" ? c.income : c.expense;
    return (
      <Card key={item.key}>
        <View style={ui.spaceBetween}>
          <View style={{ flex: 1 }}>
            <Text fontWeight="bold">{item.title}</Text>
            <View style={[ui.row, { marginTop: 4, flexWrap: "wrap" }]}>
              <Muted>{describeSchedule(item)}</Muted>
              {item.source === "debtPlan" && <Badge text="Debt plan" color={c.chartInvested} />}
            </View>
          </View>
          <Text fontWeight="bold" style={{ color }}>
            {item.kind === "income" ? "+" : "-"} {formatSen(item.amountSen)}
          </Text>
        </View>
        <InfoRow
          label="Next due"
          value={
            overdue
              ? `Overdue (${shortDate(item.nextDueDate)})`
              : dueToday
                ? "Today"
                : longDate(item.nextDueDate)
          }
          valueColor={overdue ? c.expense : dueToday ? c.warning : undefined}
        />
        <InfoRow label="Account" value={money.accountName(item.accountId)} />
        {item.endDate && <InfoRow label="Ends" value={longDate(item.endDate)} />}
        <View style={[ui.row, { marginTop: 10 }]}>
          <Button
            size="sm"
            text={
              busyId === item.key
                ? "Saving..."
                : item.kind === "income"
                  ? "Mark as received"
                  : "Mark as paid"
            }
            status={overdue || dueToday ? "primary" : "info"}
            outline={!(overdue || dueToday)}
            onPress={() => pay(item)}
            disabled={busyId !== null}
            style={{ flex: 1 }}
          />
          <IconButton
            icon="create-outline"
            onPress={() =>
              item.source === "debtPlan"
                ? navigation.navigate("MoneyDebtPlanner")
                : navigation.navigate("MoneyRecurringForm", { itemId: item.key })
            }
          />
          <IconButton icon="trash-outline" color={c.expense} onPress={() => remove(item)} />
        </View>
      </Card>
    );
  };

  return (
    <MoneyScreen title="Recurring income & bills" onBack={() => navigation.goBack()}>
      {!money.ready ? (
        <LoadingView />
      ) : (
        <>
          <Card>
            <InfoRow label="Regular income / month" value={formatSen(monthlyTotal(incomes))} valueColor={c.income} />
            <InfoRow label="Regular bills / month" value={formatSen(monthlyTotal(bills))} valueColor={c.expense} />
            <Muted style={{ marginTop: 8 }}>
              These are added to your 30-day forecast on their due dates.
            </Muted>
          </Card>
          <Button
            text="Add recurring item"
            leftContent={<Ionicons name="add" size={18} color="#FFF" />}
            onPress={() => navigation.navigate("MoneyRecurringForm")}
            disabled={money.accounts.length === 0}
          />
          {money.accounts.length === 0 && (
            <Muted style={{ marginTop: 6 }}>Add an account first.</Muted>
          )}

          <SectionTitle>Income</SectionTitle>
          {incomes.length === 0 ? (
            <EmptyState icon="cash-outline" title="No regular income" message="e.g. allowance on the 1st, salary, PTPTN disbursement." />
          ) : (
            incomes.map(renderItem)
          )}

          <SectionTitle>Bills</SectionTitle>
          {bills.length === 0 ? (
            <EmptyState icon="document-text-outline" title="No bills" message="e.g. rent on the 5th, phone bill, subscriptions." />
          ) : (
            bills.map(renderItem)
          )}
        </>
      )}
    </MoneyScreen>
  );
}
