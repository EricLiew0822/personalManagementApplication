// Debt list: balance, rate, minimum payment and payoff date when paying only the minimum
// Debts whose minimum doesn't cover interest are flagged
import React from "react";
import { View } from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Text } from "react-native-rapi-ui";
import { Ionicons } from "@expo/vector-icons";
import { MoneyParamList } from "../types/moneyNavigation";
import { useMoney } from "../hooks/MoneyProvider";
import {
  Button,
  Badge,
  Banner,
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
  Debt,
  confirmAction,
  debtTypeLabel,
  errorText,
  formatSen,
  longDate,
} from "../hooks/moneyShared";
import { deleteDebt, toDebtInput } from "../hooks/moneyData";
import { minimumDoesNotReduce, minPayment, payoffWithMinimum } from "../engines/debt";

export function describeMinimum(d: Debt): string {
  if (d.minPaymentType === "percent") {
    return `${d.minPaymentPercent}% of balance, at least ${formatSen(d.minPaymentSen)}`;
  }
  return `${formatSen(d.minPaymentSen)} / month`;
}

export default function MoneyDebts({
  navigation,
}: NativeStackScreenProps<MoneyParamList, "MoneyDebts">) {
  const money = useMoney();
  const c = useMoneyColors();

  const total = money.debts.reduce((s, d) => s + Math.max(d.balanceSen, 0), 0);
  const totalMin = money.debts.reduce(
    (s, d) => s + (d.balanceSen > 0 ? Math.min(minPayment(toDebtInput(d), d.balanceSen), d.balanceSen) : 0),
    0,
  );

  const remove = (d: Debt) =>
    confirmAction(
      "Delete debt?",
      `"${d.name}" will be removed from your net worth and future plans. Past payments are kept.`,
      async () => {
        try {
          await deleteDebt(money.uid, d.key);
        } catch (error) {
          alert(errorText(error));
        }
      },
    );

  return (
    <MoneyScreen title="Debts" onBack={() => navigation.goBack()}>
      {!money.ready ? (
        <LoadingView />
      ) : (
        <>
          <Card>
            <Muted>Total debt</Muted>
            <Text size="h3" fontWeight="bold" style={{ color: total > 0 ? c.expense : c.income }}>
              {formatSen(total)}
            </Text>
            <InfoRow label="Total minimum payments / month" value={formatSen(totalMin)} />
          </Card>

          {money.plan && (
            <Banner icon="git-branch-outline" color={c.primary} title="Repayment plan active">
              <Text size="sm" style={{ marginTop: 4 }}>
                {formatSen(money.plan.monthlyBudgetSen)} a month ({money.plan.strategy}), debt-free
                by {longDate(money.plan.debtFreeDate)}.
              </Text>
            </Banner>
          )}

          <View style={[ui.row, { marginBottom: 5 }]}>
            <Button
              text="Add debt"
              leftContent={<Ionicons name="add" size={18} color="#FFF" />}
              onPress={() => navigation.navigate("MoneyDebtForm")}
              style={{ flex: 1 }}
            />
            <Button
              text="Plan repayment"
              outline
              leftContent={<Ionicons name="git-branch-outline" size={18} color={c.primary} />}
              onPress={() => navigation.navigate("MoneyDebtPlanner")}
              style={{ flex: 1 }}
              disabled={money.debts.length === 0}
            />
          </View>

          <SectionTitle>Your debts</SectionTitle>
          {money.debts.length === 0 ? (
            <EmptyState
              icon="card-outline"
              title="No debts"
              message="Add a PTPTN loan, car loan, credit card balance or other debt to plan its repayment."
            />
          ) : (
            money.debts.map((d) => {
              const input = toDebtInput(d);
              const flagged = minimumDoesNotReduce(input);
              const minOnly = d.balanceSen > 0 && !flagged ? payoffWithMinimum(input) : null;
              return (
                <Card key={d.key}>
                  <View style={ui.spaceBetween}>
                    <View style={{ flex: 1 }}>
                      <Text fontWeight="bold">{d.name}</Text>
                      <View style={[ui.row, { marginTop: 4 }]}>
                        <Badge text={debtTypeLabel[d.debtType]} color={c.primary} />
                        {d.balanceSen <= 0 && <Badge text="Paid off" color={c.income} />}
                      </View>
                    </View>
                    <Text fontWeight="bold" style={{ color: c.expense }}>
                      {formatSen(d.balanceSen)}
                    </Text>
                  </View>
                  <InfoRow label="Interest rate" value={`${d.annualRate}% p.a.`} />
                  <InfoRow label="Minimum payment" value={describeMinimum(d)} />
                  {minOnly && minOnly.canRepay && (
                    <InfoRow
                      label="Paying only the minimum"
                      value={`${minOnly.months} months, ${formatSen(minOnly.totalInterestSen)} interest`}
                    />
                  )}
                  {flagged && (
                    <Text size="sm" style={{ color: c.expense, marginTop: 8 }}>
                      ⚠ Minimum payment does not reduce this balance (monthly interest is{" "}
                      {formatSen(Math.round((d.balanceSen * d.annualRate) / 1200))}).
                    </Text>
                  )}
                  {d.debtType === "ptptn" && (
                    <Muted style={{ marginTop: 6 }}>
                      Estimate: ujrah modelled as {d.annualRate}% p.a. on the remaining balance.
                    </Muted>
                  )}
                  <View style={[ui.row, { marginTop: 10, justifyContent: "flex-end" }]}>
                    <Button
                      size="sm"
                      text="Correct to statement"
                      outline
                      onPress={() => navigation.navigate("MoneyDebtForm", { debtId: d.key })}
                    />
                    <IconButton icon="trash-outline" color={c.expense} onPress={() => remove(d)} />
                  </View>
                </Card>
              );
            })
          )}
        </>
      )}
    </MoneyScreen>
  );
}
