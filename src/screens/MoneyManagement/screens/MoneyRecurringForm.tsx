// Add / edit recurring income or a bill
// Monthly items: dueDay = min(dayOfMonth, days in month), so a 31st item lands on Apr 30 and Feb 28/29
import React, { useState } from "react";
import { View } from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Text } from "react-native-rapi-ui";
import { MoneyParamList } from "../types/moneyNavigation";
import { useMoney } from "../data/MoneyProvider";
import { TextInput, Button, Picker, Card, ChipGroup, InfoRow, Label, MoneyScreen, Muted } from "../components/MoneyUI";
import {
  Frequency,
  RecurringKind,
  WEEKDAYS,
  errorText,
  expenseCategories,
  formatSen,
  incomeCategories,
  isValidDateStr,
  longDate,
  parseSen,
  senToInput,
} from "../data/moneyShared";
import { saveRecurring } from "../data/moneyData";
import { firstDueOnOrAfter, occurrencesBetween } from "../engines/recurring";

export default function MoneyRecurringForm ({
  navigation,
  route,
}: NativeStackScreenProps<MoneyParamList, "MoneyRecurringForm">) {
  const money = useMoney();
  const existing = money.recurring.find((r) => r.key === route.params?.itemId);
  const today = money.today;

  const [kind, setKind] = useState<RecurringKind>(existing?.kind ?? "bill");
  const [title, setTitle] = useState(existing?.title ?? "");
  const [amount, setAmount] = useState(existing ? senToInput(existing.amountSen) : "");
  const [accountId, setAccountId] = useState(existing?.accountId ?? money.accounts[0]?.key ?? "");
  const [category, setCategory] = useState<string | null>(existing?.category || null);
  const [frequency, setFrequency] = useState<Frequency>(existing?.frequency ?? "monthly");
  const [dayOfMonth, setDayOfMonth] = useState(String(existing?.dayOfMonth ?? 1));
  const [dayOfWeek, setDayOfWeek] = useState(String(existing?.dayOfWeek ?? 1));
  const [onceDate, setOnceDate] = useState(
    existing?.frequency === "once" ? existing.nextDueDate : today,
  );
  const [endDate, setEndDate] = useState(existing?.endDate ?? "");
  const [saving, setSaving] = useState(false);

  const categories = kind === "income" ? incomeCategories : expenseCategories;
  const dom = Math.round(Number(dayOfMonth));
  const dow = Number(dayOfWeek);
  const domValid = Number.isInteger(dom) && dom >= 1 && dom <= 31;

  // Recompute the next due date only if the schedule changed (otherwise overdue bills would be skipped)
  const scheduleChanged =
    !existing ||
    existing.frequency !== frequency ||
    (frequency === "monthly" && existing.dayOfMonth !== dom) ||
    (frequency === "weekly" && existing.dayOfWeek !== dow) ||
    (frequency === "once" && existing.nextDueDate !== onceDate);

  const computeNextDue = (): string | null => {
    if (!scheduleChanged && existing) return existing.nextDueDate;
    if (frequency === "once") return isValidDateStr(onceDate) ? onceDate : null;
    if (frequency === "monthly" && !domValid) return null;
    return firstDueOnOrAfter(frequency, dom, dow, today);
  };
  const nextDue = computeNextDue();

  const preview =
    nextDue && frequency !== "once"
      ? occurrencesBetween(
          {
            key: "",
            kind,
            title,
            amountSen: 0,
            accountId,
            category: "",
            frequency,
            dayOfMonth: dom,
            dayOfWeek: dow,
            nextDueDate: nextDue,
            endDate: endDate || null,
            source: "user",
            active: true,
            deleted: false,
            createdAt: 0,
          },
          nextDue,
          "9999-12-31",
        ).slice(0, 3)
      : [];

  const save = async () => {
    const amountSen = parseSen(amount);
    if (!title.trim()) return alert("Please enter a name, e.g. Rent.");
    if (amountSen === null || amountSen <= 0) return alert("Please enter a valid amount.");
    if (!accountId) return alert("Please choose an account.");
    if (!category) return alert("Please choose a category.");
    if (frequency === "monthly" && !domValid) return alert("Day of month must be 1–31.");
    if (frequency === "once" && !isValidDateStr(onceDate)) return alert("Please enter the date as YYYY-MM-DD.");
    if (endDate && !isValidDateStr(endDate)) return alert("End date must be YYYY-MM-DD or empty.");
    if (!nextDue) return alert("Please check the schedule.");
    if (endDate && endDate < nextDue) return alert("The end date is before the next due date.");

    setSaving(true);
    try {
      await saveRecurring(money.uid, existing?.key ?? null, {
        kind,
        title: title.trim(),
        amountSen,
        accountId,
        category,
        frequency,
        dayOfMonth: frequency === "monthly" ? dom : existing?.dayOfMonth ?? 1,
        dayOfWeek: frequency === "weekly" ? dow : existing?.dayOfWeek ?? 1,
        nextDueDate: nextDue,
        endDate: endDate || null,
        source: "user",
      });
      navigation.goBack();
    } catch (error) {
      alert(`Could not save: ${errorText(error)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <MoneyScreen
      title={existing ? "Edit recurring item" : "Add recurring item"}
      onBack={() => navigation.goBack()}
    >
      <Label>Type</Label>
      <ChipGroup
        options={[
          { label: "Bill", value: "bill" as RecurringKind },
          { label: "Income", value: "income" as RecurringKind },
        ]}
        value={kind}
        onChange={(k) => {
          setKind(k);
          setCategory(null);
        }}
      />

      <Label>Name</Label>
      <TextInput
        placeholder={kind === "income" ? "e.g. Allowance, Salary" : "e.g. Rent, Phone bill"}
        value={title}
        onChangeText={setTitle}
      />

      <Label>Amount (RM)</Label>
      <TextInput placeholder="0.00" value={amount} keyboardType="decimal-pad" onChangeText={setAmount} />

      <Label>{kind === "income" ? "Paid into" : "Paid from"}</Label>
      <ChipGroup
        options={money.accounts.map((a) => ({ label: a.name, value: a.key }))}
        value={accountId}
        onChange={setAccountId}
      />

      <Label>Category</Label>
      <Picker
        // rapi-ui Picker reads value only on first render; key forces a rebuild when it changes
        key={`category-${category ?? "none"}-${categories.length}`}
        items={categories}
        value={category}
        placeholder="Choose a category"
        onValueChange={(val) => setCategory(val)}
      />

      <Label>How often</Label>
      <ChipGroup
        options={[
          { label: "Monthly", value: "monthly" as Frequency },
          { label: "Weekly", value: "weekly" as Frequency },
          { label: "Once", value: "once" as Frequency },
        ]}
        value={frequency}
        onChange={setFrequency}
      />

      {frequency === "monthly" && (
        <>
          <Label>Day of the month (1–31)</Label>
          <TextInput value={dayOfMonth} keyboardType="number-pad" onChangeText={setDayOfMonth} />
          <Muted style={{ marginTop: 6 }}>
            If a month is shorter, the last day of that month is used.
          </Muted>
        </>
      )}
      {frequency === "weekly" && (
        <>
          <Label>Day of the week</Label>
          <ChipGroup
            options={WEEKDAYS.map((d, i) => ({ label: d, value: String(i) }))}
            value={dayOfWeek}
            onChange={setDayOfWeek}
          />
        </>
      )}
      {frequency === "once" && (
        <>
          <Label>Date</Label>
          <TextInput placeholder="YYYY-MM-DD" value={onceDate} onChangeText={setOnceDate} />
        </>
      )}

      {frequency !== "once" && (
        <>
          <Label>End date (optional)</Label>
          <TextInput placeholder="YYYY-MM-DD, leave empty if no end" value={endDate} onChangeText={setEndDate} />
        </>
      )}

      {nextDue && (
        <Card style={{ marginTop: 20 }}>
          <InfoRow label="Next due" value={longDate(nextDue)} bold />
          {preview.length > 1 && (
            <InfoRow label="Then" value={preview.slice(1).map(longDate).join(", ")} />
          )}
          {/* Not `amount && …`: an empty string would render as raw text in a View and crash on native */}
          {parseSen(amount) !== null && (
            <InfoRow label="Amount" value={formatSen(parseSen(amount)!)} />
          )}
        </Card>
      )}

      <View style={{ marginTop: 10 }}>
        <Button text={saving ? "Saving..." : "Save"} onPress={save} disabled={saving} />
      </View>
      <Text size="sm" style={{ marginTop: 10, opacity: 0.6 }}>
        When it is due, use &ldquo;Mark as paid&rdquo; so the payment is recorded once and not counted in
        your average daily spending.
      </Text>
    </MoneyScreen>
  );
}
