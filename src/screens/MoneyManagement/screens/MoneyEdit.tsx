// Edit a transaction: revert the old balance effect, then apply the new one (same batched write)
// Transactions from recurring items, debt plans or investments lock amount and account; only title, category, note and date can change
import React, { useState } from "react";
import { Switch, View } from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Text } from "react-native-rapi-ui";
import { MoneyParamList } from "../types/moneyNavigation";
import { useMoney } from "../hooks/MoneyProvider";
import { TextInput, Button, Picker, Banner, ChipGroup, Label, MoneyScreen, Muted, styles as ui, useMoneyColors } from "../components/MoneyUI";
import {
  errorText,
  expenseCategories,
  formatSen,
  incomeCategories,
  isValidDateStr,
  parseSen,
  senToInput,
  transactionTypeLabel,
} from "../hooks/moneyShared";
import { updateTransaction } from "../hooks/moneyData";

type FormType = "expense" | "income" | "transfer";

export default function MoneyEdit ({
  navigation,
  route,
}: NativeStackScreenProps<MoneyParamList, "MoneyEdit">) {
  const money = useMoney();
  const c = useMoneyColors();
  // Prefer the latest Provider data (fall back to the passed params)
  const original =
    money.transactions.find((t) => t.key === route.params.key) ?? route.params;

  const locked =
    original.isRecurring ||
    !!original.debtAllocation ||
    !!original.holdingId ||
    original.type === "investBuy" ||
    original.type === "investSell";

  const [type, setType] = useState<FormType>(
    locked ? "expense" : (original.type as FormType),
  );
  const [accountId, setAccountId] = useState(original.accountId);
  const [toAccountId, setToAccountId] = useState(original.toAccountId ?? "");
  const [title, setTitle] = useState(original.title);
  const [amount, setAmount] = useState(senToInput(original.amountSen));
  const [date, setDate] = useState(original.date);
  const [category, setCategory] = useState<string | null>(original.category || null);
  const [note, setNote] = useState(original.note);
  const [oneOff, setOneOff] = useState(original.oneOff === true);
  const [saving, setSaving] = useState(false);

  const effectiveType = locked ? original.type : type;
  const categories =
    effectiveType === "income" ? incomeCategories : expenseCategories;
  const accountOptions = money.accounts.map((a) => ({ label: a.name, value: a.key }));

  const save = async () => {
    const amountSen = locked ? original.amountSen : parseSen(amount);
    const trimmedTitle = title.trim();
    if (!trimmedTitle) return alert("Title is required.");
    if (amountSen === null || amountSen <= 0) return alert("Please enter a valid amount.");
    if (!isValidDateStr(date)) return alert("Please enter the date as YYYY-MM-DD.");
    if (date > money.today) return alert("The date cannot be in the future.");
    if (!locked) {
      if (!accountId) return alert("Please choose an account.");
      if (type === "transfer" && (!toAccountId || toAccountId === accountId)) {
        return alert("Please choose two different accounts.");
      }
      if (type !== "transfer" && !category) return alert("Please choose a category.");
      // increment() doesn't check balances, so validate transfers here (after reverting the old amount)
      if (type === "transfer") {
        const from = money.accounts.find((a) => a.key === accountId);
        const restored =
          original.type === "transfer" && original.accountId === accountId
            ? original.amountSen
            : 0;
        if (from && amountSen > from.balanceSen + restored) {
          return alert(`${from.name} only has ${formatSen(from.balanceSen + restored)}.`);
        }
      }
    }

    setSaving(true);
    try {
      await updateTransaction(money.uid, original, {
        type: effectiveType,
        title: trimmedTitle,
        amountSen,
        category:
          effectiveType === "transfer" ? "Transfer" : category ?? original.category,
        note: note.trim(),
        date,
        accountId: locked ? original.accountId : accountId,
        toAccountId: locked
          ? original.toAccountId ?? null
          : type === "transfer"
            ? toAccountId
            : null,
        oneOff: !locked && type === "expense" && oneOff,
      });
      alert("Transaction updated successfully.");
      navigation.goBack();
    } catch (error) {
      alert(`Error updating transaction: ${errorText(error)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <MoneyScreen title="Edit transaction" onBack={() => navigation.goBack()}>
      {locked ? (
        <Banner icon="lock-closed-outline" color={c.muted} title={transactionTypeLabel[original.type]}>
          <Text size="sm" style={{ marginTop: 4 }}>
            {formatSen(original.amountSen)} from {money.accountName(original.accountId)}. This
            transaction was created from{" "}
            {original.holdingId ? "an investment" : original.debtAllocation ? "the debt plan" : "a recurring item"}
            , so the amount and account are locked. Delete it and record it again to change
            them.
          </Text>
        </Banner>
      ) : (
        <>
          <Label>Type</Label>
          <ChipGroup
            options={[
              { label: "Expense", value: "expense" as FormType },
              { label: "Income", value: "income" as FormType },
              { label: "Transfer", value: "transfer" as FormType },
            ]}
            value={type}
            onChange={(t) => {
              setType(t);
              setCategory(null);
            }}
          />

          <Label>{type === "transfer" ? "From account" : "Account"}</Label>
          <ChipGroup options={accountOptions} value={accountId} onChange={setAccountId} />
          {type === "transfer" && (
            <>
              <Label>To account</Label>
              <ChipGroup options={accountOptions} value={toAccountId} onChange={setToAccountId} />
            </>
          )}
        </>
      )}

      <Label>Title</Label>
      <TextInput value={title} autoCapitalize="sentences" onChangeText={setTitle} />

      {!locked && (
        <>
          <Label>Amount (RM)</Label>
          <TextInput value={amount} keyboardType="decimal-pad" onChangeText={setAmount} />
          {type === "expense" && (
            <View style={[ui.spaceBetween, { marginTop: 12 }]}>
              <View style={{ flex: 1 }}>
                <Text>One-off purchase</Text>
                <Muted>Not counted in your average daily spending.</Muted>
              </View>
              <Switch value={oneOff} onValueChange={setOneOff} />
            </View>
          )}
        </>
      )}

      <Label>Date</Label>
      <TextInput placeholder="YYYY-MM-DD" value={date} onChangeText={setDate} />

      {(effectiveType === "income" || effectiveType === "expense") && (
        <>
          <Label>Category</Label>
          <Picker
            // rapi-ui Picker reads value only on first render; key forces a rebuild when it changes
            key={`category-${category ?? "none"}-${categories.length}`}
            items={categories}
            value={category}
            placeholder="Choose a category"
            onValueChange={(val) => setCategory(val)}
          />
        </>
      )}

      <Label>Note (optional)</Label>
      <TextInput value={note} multiline numberOfLines={3} onChangeText={setNote} />

      <View style={{ marginTop: 25 }}>
        <Button text={saving ? "Saving..." : "Save"} onPress={save} disabled={saving} />
      </View>
    </MoneyScreen>
  );
}
