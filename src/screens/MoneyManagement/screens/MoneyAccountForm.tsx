// Add / edit an account
import React, { useState } from "react";
import { Switch, View } from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Text } from "react-native-rapi-ui";
import { MoneyParamList } from "../types/moneyNavigation";
import { useMoney } from "../hooks/MoneyProvider";
import { TextInput, Button, ChipGroup, Label, MoneyScreen, Muted, styles as ui } from "../components/MoneyUI";
import {
  AccountType,
  accountTypeOptions,
  errorText,
  parseSen,
  senToInput,
} from "../hooks/moneyShared";
import { saveAccount } from "../hooks/moneyData";

export default function MoneyAccountForm({
  navigation,
  route,
}: NativeStackScreenProps<MoneyParamList, "MoneyAccountForm">) {
  const money = useMoney();
  const existing = money.accounts.find((a) => a.key === route.params?.accountId);

  const [name, setName] = useState(existing?.name ?? "");
  const [accountType, setAccountType] = useState<AccountType>(
    existing?.accountType ?? "bank",
  );
  const [balance, setBalance] = useState(existing ? senToInput(existing.balanceSen) : "");
  const [includeInForecast, setIncludeInForecast] = useState(
    existing?.includeInForecast ?? true,
  );
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const trimmed = name.trim();
    const balanceSen = parseSen(balance || "0");
    if (!trimmed) return alert("Please enter an account name.");
    if (balanceSen === null) return alert("Please enter a valid balance, e.g. 450.00");

    setSaving(true);
    try {
      await saveAccount(money.uid, existing?.key ?? null, {
        name: trimmed,
        accountType,
        balanceSen,
        includeInForecast,
      });
      navigation.goBack();
    } catch (error) {
      alert(`Could not save the account: ${errorText(error)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <MoneyScreen
      title={existing ? "Edit account" : "Add account"}
      onBack={() => navigation.goBack()}
    >
      <Label>Account name</Label>
      <TextInput placeholder="e.g. Maybank, Cash, Touch 'n Go" value={name} onChangeText={setName} />

      <Label>Type</Label>
      <ChipGroup
        options={accountTypeOptions as { label: string; value: AccountType }[]}
        value={accountType}
        onChange={setAccountType}
      />

      <Label>{existing ? "Balance (RM)" : "Current balance (RM)"}</Label>
      <TextInput
        placeholder="0.00"
        value={balance}
        keyboardType="numbers-and-punctuation"
        onChangeText={setBalance}
      />
      {existing && (
        <Muted style={{ marginTop: 6 }}>
          Transactions change this balance automatically. Only edit it to match your real
          balance.
        </Muted>
      )}

      <View style={[ui.spaceBetween, { marginTop: 20 }]}>
        <View style={{ flex: 1 }}>
          <Text>Include in cash-flow forecast</Text>
          <Muted>Turn off for money you will not spend, e.g. a fixed deposit.</Muted>
        </View>
        <Switch value={includeInForecast} onValueChange={setIncludeInForecast} />
      </View>

      <Button
        text={saving ? "Saving..." : "Save"}
        onPress={save}
        disabled={saving}
        style={{ marginTop: 25 }}
      />
    </MoneyScreen>
  );
}
