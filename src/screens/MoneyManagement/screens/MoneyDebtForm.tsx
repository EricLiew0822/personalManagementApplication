// Add / edit a debt (also used to set the balance from a bank statement)
// Choosing a type fills defaults: credit card 18% p.a., min 5% or RM50; PTPTN 1%; car loan 4.5% (reducing balance)
import React, { useState } from "react";
import { View } from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Text } from "react-native-rapi-ui";
import { MoneyParamList } from "../types/moneyNavigation";
import { useMoney } from "../hooks/MoneyProvider";
import { TextInput, Button, Card, ChipGroup, InfoRow, Label, MoneyScreen, Muted, useMoneyColors } from "../components/MoneyUI";
import {
  DebtType,
  debtDefaults,
  debtTypeOptions,
  errorText,
  formatSen,
  parseSen,
  senToInput,
} from "../hooks/moneyShared";
import { saveDebt } from "../hooks/moneyData";
import { minimumDoesNotReduce, payoffWithMinimum } from "../engines/debt";

export default function MoneyDebtForm({
  navigation,
  route,
}: NativeStackScreenProps<MoneyParamList, "MoneyDebtForm">) {
  const money = useMoney();
  const c = useMoneyColors();
  const existing = money.debts.find((d) => d.key === route.params?.debtId);

  const [name, setName] = useState(existing?.name ?? "");
  const [debtType, setDebtType] = useState<DebtType>(existing?.debtType ?? "creditCard");
  const [balance, setBalance] = useState(existing ? senToInput(existing.balanceSen) : "");
  const [rate, setRate] = useState(String(existing?.annualRate ?? debtDefaults.creditCard.annualRate));
  const [minType, setMinType] = useState<"fixed" | "percent">(
    existing?.minPaymentType ?? debtDefaults.creditCard.minPaymentType,
  );
  const [minAmount, setMinAmount] = useState(
    existing ? senToInput(existing.minPaymentSen) : senToInput(debtDefaults.creditCard.minPaymentSen),
  );
  const [minPercent, setMinPercent] = useState(
    String(existing?.minPaymentPercent ?? debtDefaults.creditCard.minPaymentPercent),
  );
  const [saving, setSaving] = useState(false);

  const changeType = (t: DebtType) => {
    setDebtType(t);
    if (existing) return; // don't overwrite the user's figures when editing
    const d = debtDefaults[t];
    setRate(String(d.annualRate));
    setMinType(d.minPaymentType);
    setMinAmount(d.minPaymentSen ? senToInput(d.minPaymentSen) : "");
    setMinPercent(String(d.minPaymentPercent));
    if (!name.trim()) {
      setName(debtTypeOptions.find((o) => o.value === t)?.label ?? "");
    }
  };

  const balanceSen = parseSen(balance);
  const rateNum = Number(rate);
  const minSen = parseSen(minAmount || "0");
  const pctNum = Number(minPercent);

  const preview =
    balanceSen !== null && balanceSen > 0 && Number.isFinite(rateNum) && minSen !== null
      ? {
          id: "preview",
          label: name,
          balanceSen,
          annualRate: rateNum,
          minPaymentType: minType,
          minPaymentSen: minSen,
          minPaymentPercent: pctNum || 0,
        }
      : null;
  const flagged = preview ? minimumDoesNotReduce(preview) : false;
  const minOnly = preview && !flagged && ((minSen ?? 0) > 0 || pctNum > 0) ? payoffWithMinimum(preview) : null;

  const save = async () => {
    if (!name.trim()) return alert("Please enter a name, e.g. PTPTN.");
    if (balanceSen === null || balanceSen < 0) return alert("Please enter a valid balance.");
    if (!Number.isFinite(rateNum) || rateNum < 0 || rateNum > 36) {
      return alert("Interest rate must be between 0 and 36% p.a.");
    }
    if (minSen === null || minSen < 0) return alert("Please enter a valid minimum payment.");
    if (minType === "percent" && (!(pctNum > 0) || pctNum > 100)) {
      return alert("Minimum payment percentage must be between 0 and 100.");
    }
    if (minType === "fixed" && minSen <= 0 && balanceSen > 0) {
      return alert("Please enter the monthly instalment.");
    }

    setSaving(true);
    try {
      await saveDebt(money.uid, existing?.key ?? null, {
        name: name.trim(),
        debtType,
        balanceSen,
        annualRate: rateNum,
        minPaymentType: minType,
        minPaymentSen: minSen,
        minPaymentPercent: minType === "percent" ? pctNum : existing?.minPaymentPercent ?? 5,
      });
      navigation.goBack();
    } catch (error) {
      alert(`Could not save: ${errorText(error)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <MoneyScreen title={existing ? "Edit debt" : "Add debt"} onBack={() => navigation.goBack()}>
      <Label>Type</Label>
      <ChipGroup
        options={debtTypeOptions as { label: string; value: DebtType }[]}
        value={debtType}
        onChange={changeType}
      />

      <Label>Name</Label>
      <TextInput placeholder="e.g. PTPTN, Myvi loan, Visa card" value={name} onChangeText={setName} />

      <Label>Outstanding balance (RM)</Label>
      <TextInput placeholder="0.00" value={balance} keyboardType="decimal-pad" onChangeText={setBalance} />
      {existing && (
        <Muted style={{ marginTop: 6 }}>
          The app reduces this after each plan payment. If your bank statement shows a
          different figure, type it here.
        </Muted>
      )}

      <Label>Interest rate (% per year)</Label>
      <TextInput value={rate} keyboardType="decimal-pad" onChangeText={setRate} />
      {debtType === "creditCard" && (
        <Muted style={{ marginTop: 6 }}>
          BNM tiered rates: 15%, 17% or 18% p.a. depending on your payment record.
        </Muted>
      )}
      {debtType === "carLoan" && (
        <Muted style={{ marginTop: 6 }}>
          Loans signed from 1 June 2026 use reducing balance. Older flat-rate loans are an
          estimate.
        </Muted>
      )}

      <Label>Minimum payment</Label>
      <ChipGroup
        options={[
          { label: "Fixed instalment", value: "fixed" as const },
          { label: "% of balance", value: "percent" as const },
        ]}
        value={minType}
        onChange={setMinType}
      />
      {minType === "percent" ? (
        <View style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Label>Percent (%)</Label>
            <TextInput value={minPercent} keyboardType="decimal-pad" onChangeText={setMinPercent} />
          </View>
          <View style={{ flex: 1 }}>
            <Label>At least (RM)</Label>
            <TextInput value={minAmount} keyboardType="decimal-pad" onChangeText={setMinAmount} />
          </View>
        </View>
      ) : (
        <>
          <Label>Monthly instalment (RM)</Label>
          <TextInput placeholder="0.00" value={minAmount} keyboardType="decimal-pad" onChangeText={setMinAmount} />
        </>
      )}

      {preview && (
        <Card style={{ marginTop: 20 }}>
          <InfoRow label="Monthly interest now" value={formatSen(Math.round((preview.balanceSen * preview.annualRate) / 1200))} />
          {flagged ? (
            <Text size="sm" style={{ color: c.expense, marginTop: 8 }}>
              ⚠ Minimum payment does not reduce this balance. It stays in your plan, and extra
              money from your monthly budget can still clear it.
            </Text>
          ) : minOnly && minOnly.canRepay ? (
            <InfoRow
              label="Paying only the minimum"
              value={`${minOnly.months} months, ${formatSen(minOnly.totalInterestSen)} interest`}
            />
          ) : null}
        </Card>
      )}

      <Button text={saving ? "Saving..." : "Save"} onPress={save} disabled={saving} style={{ marginTop: 15 }} />
    </MoneyScreen>
  );
}
