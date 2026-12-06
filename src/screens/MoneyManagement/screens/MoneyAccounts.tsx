// Account list: cash / bank / e-wallet, each with its own balance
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
  Card,
  EmptyState,
  IconButton,
  LoadingView,
  MoneyScreen,
  Muted,
  SectionTitle,
  styles as ui,
  useMoneyColors,
} from "../components/MoneyUI";
import { accountTypeIcon, confirmAction, formatSen, errorText } from "../hooks/moneyShared";
import { deleteAccount } from "../hooks/moneyData";

export default function MoneyAccounts({
  navigation,
}: NativeStackScreenProps<MoneyParamList, "MoneyAccounts">) {
  const money = useMoney();
  const c = useMoneyColors();

  const total = money.accounts.reduce((s, a) => s + a.balanceSen, 0);
  const inForecast = money.forecast.startBalanceSen;

  const remove = (id: string, name: string) => {
    const used =
      money.transactions.some((t) => t.accountId === id || t.toAccountId === id) ||
      money.recurring.some((r) => r.accountId === id);
    if (used) {
      alert(
        `"${name}" still has transactions or recurring items. Delete or move them first, or set its balance to zero instead.`,
      );
      return;
    }
    confirmAction("Delete account?", `"${name}" will be deleted.`, async () => {
      try {
        await deleteAccount(money.uid, id);
      } catch (error) {
        alert(errorText(error));
      }
    });
  };

  return (
    <MoneyScreen title="Accounts" onBack={() => navigation.goBack()}>
      {!money.ready ? (
        <LoadingView />
      ) : (
        <>
          <Card>
            <Muted>Total in all accounts</Muted>
            <Text size="h3" fontWeight="bold" style={{ color: total >= 0 ? c.income : c.expense }}>
              {formatSen(total)}
            </Text>
            <Muted style={{ marginTop: 4 }}>
              Used by the forecast: {formatSen(inForecast)}
            </Muted>
          </Card>

          <View style={[ui.row, { marginBottom: 5 }]}>
            <Button
              text="Add account"
              leftContent={<Ionicons name="add" size={18} color="#FFF" />}
              onPress={() => navigation.navigate("MoneyAccountForm")}
              style={{ flex: 1 }}
            />
            <Button
              text="Transfer"
              outline
              leftContent={<Ionicons name="swap-horizontal" size={18} color={c.primary} />}
              onPress={() => navigation.navigate("MoneyAdd", { type: "transfer" })}
              style={{ flex: 1 }}
              disabled={money.accounts.length < 2}
            />
          </View>

          <SectionTitle>Your accounts</SectionTitle>
          {money.accounts.length === 0 ? (
            <EmptyState
              icon="wallet-outline"
              title="No accounts yet"
              message="Add cash, a bank account or an e-wallet with its current balance."
            />
          ) : (
            money.accounts.map((a) => (
              <Card
                key={a.key}
                onPress={() => navigation.navigate("MoneyAccountForm", { accountId: a.key })}
              >
                <View style={ui.spaceBetween}>
                  <Ionicons name={accountTypeIcon[a.accountType] as any} size={24} color={c.primary} />
                  <View style={{ flex: 1 }}>
                    <Text fontWeight="bold">{a.name}</Text>
                    <View style={[ui.row, { marginTop: 4 }]}>
                      <Badge
                        text={a.accountType === "ewallet" ? "E-wallet" : a.accountType === "bank" ? "Bank" : "Cash"}
                        color={c.primary}
                      />
                      {!a.includeInForecast && <Badge text="Not in forecast" color={c.muted} />}
                    </View>
                  </View>
                  <Text fontWeight="bold" style={{ color: a.balanceSen >= 0 ? c.text : c.expense }}>
                    {formatSen(a.balanceSen)}
                  </Text>
                  <IconButton icon="trash-outline" color={c.expense} onPress={() => remove(a.key, a.name)} />
                </View>
              </Card>
            ))
          )}
        </>
      )}
    </MoneyScreen>
  );
}
