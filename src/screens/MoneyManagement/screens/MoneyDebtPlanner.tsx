// Debt repayment planner (Innovation 3)
// Enter a monthly budget (M) and compare avalanche (highest rate first) with snowball (smallest balance first):
// payoff date, total interest, payoff month per debt; what-if shows how much sooner extra payments finish
// "Apply plan" creates a monthly bill (ending at payoff) that appears in the cash-flow forecast
import React, { useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Text } from "react-native-rapi-ui";
import { MoneyParamList } from "../types/moneyNavigation";
import { useMoney } from "../hooks/MoneyProvider";
import {
  TextInput,
  Button,
  Badge,
  Banner,
  Card,
  ChipGroup,
  EmptyState,
  InfoRow,
  Label,
  LoadingView,
  MoneyScreen,
  Muted,
  SectionTitle,
  styles as ui,
  useMoneyColors,
} from "../components/MoneyUI";
import {
  confirmAction,
  errorText,
  formatSen,
  longDate,
  parseSen,
  senToInput,
} from "../hooks/moneyShared";
import { applyRepaymentPlan, cancelRepaymentPlan, toDebtInput } from "../hooks/moneyData";
import {
  SimulationResult,
  Strategy,
  minimumDoesNotReduce,
  simulate,
  totalMinimumSen,
} from "../engines/debt";
import { firstDueOnOrAfter } from "../engines/recurring";
import AdviceBox from "../components/MoneyAdviceBox";
import { explainWithAI } from "../engines/ai";
import {
  buildDebtPlanSummary,
  buildDebtPlanTemplate,
  planMonthDate as monthDate,
} from "../engines/summaries";

export default function MoneyDebtPlanner({
  navigation,
}: NativeStackScreenProps<MoneyParamList, "MoneyDebtPlanner">) {
  const money = useMoney();
  const c = useMoneyColors();
  const debts = money.debts.filter((d) => d.balanceSen > 0);
  const inputs = useMemo(() => debts.map(toDebtInput), [money.debts]);
  const minTotal = totalMinimumSen(inputs);

  const [budget, setBudget] = useState(
    money.plan ? senToInput(money.plan.monthlyBudgetSen) : minTotal > 0 ? senToInput(minTotal) : "",
  );
  const [extra, setExtra] = useState("50.00");
  const [strategy, setStrategy] = useState<Strategy>(money.plan?.strategy ?? "avalanche");
  const [accountId, setAccountId] = useState(money.plan?.accountId ?? money.accounts[0]?.key ?? "");
  const [dayOfMonth, setDayOfMonth] = useState(String(money.plan?.dayOfMonth ?? 1));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!accountId && money.accounts[0]) setAccountId(money.accounts[0].key);
  }, [money.accounts]);
  useEffect(() => {
    if (!budget && minTotal > 0) setBudget(senToInput(minTotal));
  }, [minTotal]);

  const budgetSen = parseSen(budget);
  const extraSen = parseSen(extra || "0") ?? 0;
  const budgetOk = budgetSen !== null && budgetSen >= minTotal && budgetSen > 0;

  const results = useMemo(() => {
    if (!budgetOk || inputs.length === 0) return null;
    return {
      avalanche: simulate(inputs, budgetSen!, "avalanche"),
      snowball: simulate(inputs, budgetSen!, "snowball"),
    };
  }, [inputs, budgetSen, budgetOk]);

  const chosen = results?.[strategy] ?? null;
  const other = results?.[strategy === "avalanche" ? "snowball" : "avalanche"] ?? null;
  const whatIf = useMemo(
    () => (budgetOk && extraSen > 0 ? simulate(inputs, budgetSen! + extraSen, strategy) : null),
    [inputs, budgetSen, extraSen, strategy, budgetOk],
  );

  const dom = Math.round(Number(dayOfMonth));
  const domValid = Number.isInteger(dom) && dom >= 1 && dom <= 31;
  const firstDue = domValid ? firstDueOnOrAfter("monthly", dom, 0, money.today) : money.today;

  const nameOf = (id: string) => debts.find((d) => d.key === id)?.name ?? "Debt";

  // ================= Apply plan =================
  const apply = () => {
    if (!chosen || !chosen.canRepay || budgetSen === null) return;
    if (!accountId) return alert("Please choose the account the payment comes from.");
    if (!domValid) return alert("Payment day must be 1–31.");
    const debtFreeDate = monthDate(firstDue, chosen.months, dom);
    confirmAction(
      "Apply this plan?",
      `A monthly bill of ${formatSen(budgetSen)} from ${money.accountName(accountId)} will be added to your forecast from ${longDate(
        firstDue,
      )} until ${longDate(debtFreeDate)}.`,
      async () => {
        setSaving(true);
        try {
          await applyRepaymentPlan(
            money.uid,
            {
              strategy,
              monthlyBudgetSen: budgetSen,
              order: chosen.order,
              months: chosen.months,
              totalInterestSen: chosen.totalInterestSen,
              debtFreeDate,
              accountId,
              dayOfMonth: dom,
              createdAt: Date.now(),
            },
            firstDue,
          );
          alert("Plan applied. The monthly payment now appears in your cash-flow forecast.");
        } catch (error) {
          alert(`Could not apply the plan: ${errorText(error)}`);
        } finally {
          setSaving(false);
        }
      },
      "Apply",
    );
  };

  const cancel = () =>
    confirmAction(
      "Cancel plan?",
      "The monthly plan payment will be removed from your forecast. Your debts are not changed.",
      async () => {
        try {
          await cancelRepaymentPlan(money.uid);
        } catch (error) {
          alert(errorText(error));
        }
      },
      "Cancel plan",
    );

  // ================= AI =================
  const summaryInput = () =>
    chosen && other
      ? {
          chosen,
          other,
          whatIf,
          extraSen,
          strategy,
          debts,
          firstDue,
          dayOfMonth: dom || 1,
        }
      : null;
  const buildSummary = () => {
    const input = summaryInput();
    return input ? buildDebtPlanSummary(input) : {};
  };
  const template = () => {
    const input = summaryInput();
    return input ? buildDebtPlanTemplate(input) : "";
  };

  // ================= Render =================
  const renderResult = (r: SimulationResult, label: string) => {
    const isChosen = r.strategy === strategy;
    const better =
      results &&
      r.totalInterestSen <
        results[r.strategy === "avalanche" ? "snowball" : "avalanche"].totalInterestSen;
    return (
      <Card
        key={r.strategy}
        onPress={() => setStrategy(r.strategy)}
        style={isChosen ? { borderColor: c.primary, borderWidth: 2 } : undefined}
      >
        <View style={ui.spaceBetween}>
          <Text fontWeight="bold">{label}</Text>
          <View style={ui.row}>
            {better && <Badge text="Less interest" color={c.income} />}
            {isChosen && <Badge text="Selected" color={c.primary} />}
          </View>
        </View>
        {r.canRepay ? (
          <>
            <InfoRow
              label="Debt-free after"
              value={`${r.months} months (${longDate(monthDate(firstDue, r.months, dom || 1))})`}
              bold
            />
            <InfoRow label="Total interest" value={formatSen(r.totalInterestSen)} />
            <Muted style={{ marginTop: 6 }}>
              Order:{" "}
              {r.order.map((id) => `${nameOf(id)} (month ${r.payoffMonth[id] ?? "–"})`).join(" → ")}
            </Muted>
          </>
        ) : (
          <Text size="sm" style={{ color: c.expense, marginTop: 6 }}>
            A budget of {formatSen(r.budgetSen)} cannot fully repay these debts within 50 years.
          </Text>
        )}
      </Card>
    );
  };

  const renderBody = () => {
    if (!money.ready) return <LoadingView />;
    if (debts.length === 0) {
      return (
        <EmptyState
          icon="card-outline"
          title="No debts to plan"
          message="Add your debts with their balance, interest rate and minimum payment first."
          action={<Button text="Add debt" onPress={() => navigation.navigate("MoneyDebtForm")} />}
        />
      );
    }

    const flagged = debts.filter((d) => minimumDoesNotReduce(toDebtInput(d)));

    return (
      <>
        {money.plan && (
          <Card>
            <Text fontWeight="bold">Current plan</Text>
            <InfoRow label="Method" value={money.plan.strategy === "avalanche" ? "Highest interest first" : "Smallest balance first"} />
            <InfoRow label="Monthly payment" value={formatSen(money.plan.monthlyBudgetSen)} />
            <InfoRow label="Paid from" value={money.accountName(money.plan.accountId)} />
            <InfoRow label="Debt-free by" value={longDate(money.plan.debtFreeDate)} bold />
            <Muted style={{ marginTop: 6 }}>
              Mark the plan payment as paid in Recurring each month; it is split across your
              debts automatically.
            </Muted>
            <Button size="sm" text="Cancel plan" status="danger" outline onPress={cancel} style={{ marginTop: 10 }} />
          </Card>
        )}

        {flagged.length > 0 && (
          <Banner icon="warning-outline" color={c.warning} title="Minimum payment too low">
            <Text size="sm" style={{ marginTop: 4 }}>
              {flagged.map((d) => d.name).join(", ")}: the minimum payment does not cover the
              monthly interest. The plan uses your whole budget to try to clear it.
            </Text>
          </Banner>
        )}

        <Label>How much can you pay towards all debts each month? (RM)</Label>
        <TextInput value={budget} keyboardType="decimal-pad" onChangeText={setBudget} />
        <Muted style={{ marginTop: 6 }}>Total minimum payments: {formatSen(minTotal)}</Muted>

        {budgetSen !== null && budgetSen < minTotal && (
          <Banner icon="alert-circle-outline" color={c.expense} title="Budget too low">
            <Text size="sm" style={{ marginTop: 4 }}>
              You need at least {formatSen(minTotal)} a month to cover all minimum payments.
            </Text>
          </Banner>
        )}

        {results && (
          <>
            <SectionTitle>Compare methods</SectionTitle>
            {renderResult(results.avalanche, "Highest interest first (avalanche)")}
            {renderResult(results.snowball, "Smallest balance first (snowball)")}
            {results.avalanche.canRepay && results.snowball.canRepay && (
              <Muted>
                {results.snowball.totalInterestSen - results.avalanche.totalInterestSen > 0
                  ? `Avalanche saves ${formatSen(
                      results.snowball.totalInterestSen - results.avalanche.totalInterestSen,
                    )} in interest. Snowball clears a whole debt sooner, which some people find motivating.`
                  : "Both methods cost about the same interest for these debts."}
              </Muted>
            )}

            <SectionTitle>What if I pay a bit more?</SectionTitle>
            <View style={[ui.row, { alignItems: "flex-end" }]}>
              <View style={{ flex: 1 }}>
                <Label>Extra each month (RM)</Label>
                <TextInput value={extra} keyboardType="decimal-pad" onChangeText={setExtra} />
              </View>
              <Button
                text="Use"
                outline
                onPress={() => budgetSen !== null && setBudget(senToInput(budgetSen + extraSen))}
                disabled={!whatIf}
              />
            </View>
            {whatIf && chosen && whatIf.canRepay && chosen.canRepay && (
              <Card style={{ marginTop: 10 }}>
                <InfoRow label={`Paying ${formatSen(budgetSen! + extraSen)} / month`} value={`${whatIf.months} months`} bold />
                <InfoRow label="Months saved" value={String(chosen.months - whatIf.months)} valueColor={c.income} />
                <InfoRow
                  label="Interest saved"
                  value={formatSen(chosen.totalInterestSen - whatIf.totalInterestSen)}
                  valueColor={c.income}
                />
              </Card>
            )}

            {chosen && chosen.canRepay && (
              <>
                <SectionTitle>First 12 months ({strategy})</SectionTitle>
                <Card>
                  {chosen.schedule.slice(0, 12).map((row) => {
                    const remaining = Object.values(row.perDebt).reduce((s, d) => s + d.balanceSen, 0);
                    const focus = chosen.order.find((id) => (row.perDebt[id]?.balanceSen ?? 0) > 0 || chosen.payoffMonth[id] === row.month);
                    return (
                      <InfoRow
                        key={row.month}
                        label={`${longDate(monthDate(firstDue, row.month, dom || 1))}${focus ? ` · focus: ${nameOf(focus)}` : ""}`}
                        value={`left ${formatSen(remaining)}`}
                      />
                    );
                  })}
                </Card>

                <AdviceBox
                  buttonText="Explain this plan with AI"
                  onExplain={() =>
                    explainWithAI(money.uid, money.settings, "debtPlan", buildSummary(), template())
                  }
                />

                <SectionTitle>Apply to forecast</SectionTitle>
                <Label>Pay from</Label>
                <ChipGroup
                  options={money.accounts.map((a) => ({ label: a.name, value: a.key }))}
                  value={accountId}
                  onChange={setAccountId}
                />
                <Label>Payment day of the month (1–31)</Label>
                <TextInput value={dayOfMonth} keyboardType="number-pad" onChangeText={setDayOfMonth} />
                <Muted style={{ marginTop: 6 }}>
                  First payment: {longDate(firstDue)}. A monthly bill of {formatSen(budgetSen!)} will
                  appear in your forecast until you are debt-free.
                </Muted>
                <Button
                  text={saving ? "Applying..." : money.plan ? "Update plan" : "Apply plan"}
                  onPress={apply}
                  disabled={saving || money.accounts.length === 0}
                  style={{ marginTop: 15 }}
                />
              </>
            )}
          </>
        )}
      </>
    );
  };

  return (
    <MoneyScreen title="Debt repayment planner" onBack={() => navigation.goBack()}>
      {renderBody()}
    </MoneyScreen>
  );
}
