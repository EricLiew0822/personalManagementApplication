// Transaction list by month with type filter; tap for Detail (comments), Edit / Delete
// Deleting reverts balances (debt-plan payments restore debts; investment transactions restore holdings)
import React, { useContext, useState } from "react";
import { FlatList, TouchableOpacity, View, StyleSheet } from "react-native";
import { useFloatingTabBarSpace } from "../../../components/FloatingTabBar";
import { useCollapseOnScroll } from "../../../components/navBarCollapse";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Text } from "react-native-rapi-ui";
import { Ionicons } from "@expo/vector-icons";
import { MoneyParamList } from "../types/moneyNavigation";
import { useMoney } from "../hooks/MoneyProvider";
import {
  Button,
  Badge,
  Card,
  ChipGroup,
  EmptyState,
  InfoRow,
  LoadingView,
  MoneyScreen,
  MoneyTabRootContext,
  Muted,
  styles as ui,
  useMoneyColors,
} from "../components/MoneyUI";
import {
  MoneyTransaction,
  addMonthsToKey,
  confirmAction,
  errorText,
  formatSen,
  monthKey,
  monthLabel,
  shortDate,
  transactionTypeLabel,
} from "../hooks/moneyShared";
import { deleteTransaction } from "../hooks/moneyData";
import { useDesktopShell } from "../../../components/DesktopShell";

type Filter = "all" | "income" | "expense" | "transfer" | "invest";

export default function MoneyList ({
  navigation,
}: NativeStackScreenProps<MoneyParamList, "MoneyList">) {
  const money = useMoney();
  const c = useMoneyColors();
  // As the Activity tab on a phone, the bar's bottom-right "+" adds instead
  const isTabRoot = useContext(MoneyTabRootContext);
  const { isDesktopShell } = useDesktopShell();
  const showAddButton = !isTabRoot || isDesktopShell;
  // Room for the floating glass tab bar (0 when not shown as a tab)
  const tabBarSpace = useFloatingTabBarSpace({ withFab: true });
  const onBarScroll = useCollapseOnScroll();
  const [month, setMonth] = useState(monthKey(money.today));
  const [filter, setFilter] = useState<Filter>("all");

  const inMonth = money.transactions.filter((t) => monthKey(t.date) === month);
  const shown = inMonth.filter((t) => {
    if (filter === "all") return true;
    if (filter === "invest") return t.type === "investBuy" || t.type === "investSell";
    return t.type === filter;
  });

  const totalIncome = inMonth
    .filter((t) => t.type === "income")
    .reduce((s, t) => s + t.amountSen, 0);
  const totalExpense = inMonth
    .filter((t) => t.type === "expense")
    .reduce((s, t) => s + t.amountSen, 0);

  const remove = (item: MoneyTransaction) => {
    const extra = item.debtAllocation
      ? " The debt balances will be increased again, and the plan payment will be due again."
      : item.holdingId
        ? money.holdings.some((h) => h.key === item.holdingId)
          ? " The holding's units and cost will be restored."
          : " The holding was already deleted, so only the money is returned."
        : item.recurringId
          ? " The recurring item will be due again."
          : "";
    confirmAction(
      "Delete transaction?",
      `"${item.title}" and its ${item.Comments.length} comment(s) will be deleted. The account balance will be restored.${extra}`,
      async () => {
        try {
          await deleteTransaction(money.uid, item, {
            recurringItem:
              money.allRecurring.find((r) => r.key === item.recurringId) ?? null,
            holdingExists: money.holdings.some((h) => h.key === item.holdingId),
          });
        } catch (error) {
          alert(`Failed to delete: ${errorText(error)}`);
        }
      },
    );
  };

  const amountStyle = (t: MoneyTransaction) => {
    if (t.type === "income" || t.type === "investSell") return { color: c.income, sign: "+" };
    if (t.type === "transfer") return { color: c.text, sign: "" };
    return { color: c.expense, sign: "-" };
  };

  const renderItem = ({ item }: { item: MoneyTransaction }) => {
    const a = amountStyle(item);
    return (
      <Card onPress={() => navigation.navigate("MoneyDetail", item)}>
        <View style={ui.spaceBetween}>
          <Text fontWeight="bold" style={{ flex: 1 }}>
            {item.title}
          </Text>
          <Text fontWeight="bold" style={{ color: a.color }}>
            {a.sign} {formatSen(item.amountSen)}
          </Text>
        </View>
        <View style={[ui.row, { marginTop: 8, flexWrap: "wrap" }]}>
          <Badge text={transactionTypeLabel[item.type]} color={a.color === c.text ? c.primary : a.color} />
          {item.isRecurring && <Badge text="Recurring" color={c.chartInvested} />}
          {item.entryMethod === "receipt" && <Badge text="Receipt" color={c.chartSaved} />}
          {item.oneOff && <Badge text="One-off" color={c.chartSpent} />}
          <Muted>{item.category}</Muted>
        </View>
        <Muted style={{ marginTop: 6 }}>
          {shortDate(item.date)} ·{" "}
          {item.type === "transfer"
            ? `${money.accountName(item.accountId)} → ${money.accountName(item.toAccountId)}`
            : money.accountName(item.accountId)}
        </Muted>
        {item.note ? (
          <Text size="sm" style={{ marginTop: 4 }}>
            {item.note}
          </Text>
        ) : null}
        <View style={[ui.row, { marginTop: 10 }]}>
          <TouchableOpacity
            style={[local.actionBtn, { borderColor: c.primary }]}
            onPress={() => navigation.navigate("MoneyEdit", item)}
          >
            <Text size="sm" fontWeight="bold" style={{ color: c.primary }}>
              Edit
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[local.actionBtn, { borderColor: c.expense }]}
            onPress={() => remove(item)}
          >
            <Text size="sm" fontWeight="bold" style={{ color: c.expense }}>
              Delete
            </Text>
          </TouchableOpacity>
          <View style={[ui.row, { marginLeft: "auto", gap: 4 }]}>
            <Ionicons name="chatbubble-outline" size={16} color={c.text} />
            <Text size="sm">{item.Comments.length}</Text>
          </View>
        </View>
      </Card>
    );
  };

  const header = (
    <>
      <View style={[ui.spaceBetween, { marginBottom: 10 }]}>
        <TouchableOpacity onPress={() => setMonth(addMonthsToKey(month, -1))} hitSlop={10}>
          <Ionicons name="chevron-back-circle-outline" size={28} color={c.primary} />
        </TouchableOpacity>
        <Text fontWeight="bold" size="lg">
          {monthLabel(month)}
        </Text>
        <TouchableOpacity onPress={() => setMonth(addMonthsToKey(month, 1))} hitSlop={10}>
          <Ionicons name="chevron-forward-circle-outline" size={28} color={c.primary} />
        </TouchableOpacity>
      </View>
      <Card>
        <InfoRow label="Income" value={formatSen(totalIncome)} valueColor={c.income} />
        <InfoRow label="Expense" value={formatSen(totalExpense)} valueColor={c.expense} />
        <InfoRow
          label="Net"
          value={formatSen(totalIncome - totalExpense)}
          valueColor={totalIncome - totalExpense >= 0 ? c.income : c.expense}
          bold
        />
      </Card>
      <ChipGroup
        options={[
          { label: "All", value: "all" as Filter },
          { label: "Expense", value: "expense" as Filter },
          { label: "Income", value: "income" as Filter },
          { label: "Transfer", value: "transfer" as Filter },
          { label: "Invest", value: "invest" as Filter },
        ]}
        value={filter}
        onChange={setFilter}
      />
      {showAddButton ? (
        <Button
          text="Add transaction"
          leftContent={<Ionicons name="add" size={20} color="#FFF" />}
          onPress={() => navigation.navigate("MoneyAdd")}
          style={{ marginVertical: 12 }}
        />
      ) : (
        <View style={{ height: 12 }} />
      )}
    </>
  );

  return (
    <MoneyScreen title="Transaction list" onBack={() => navigation.goBack()} scroll={false}>
      {!money.ready ? (
        <LoadingView message="Loading transactions..." />
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(item) => item.key}
          renderItem={renderItem}
          onScroll={onBarScroll}
          scrollEventThrottle={16}
          contentContainerStyle={{ padding: 15, paddingBottom: Math.max(40, tabBarSpace) }}
          ListHeaderComponent={header}
          ListEmptyComponent={
            <EmptyState
              icon="receipt-outline"
              title="No transactions"
              message={`Nothing recorded in ${monthLabel(month)} yet.`}
            />
          }
        />
      )}
    </MoneyScreen>
  );
}

const local = StyleSheet.create({
  actionBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
});
