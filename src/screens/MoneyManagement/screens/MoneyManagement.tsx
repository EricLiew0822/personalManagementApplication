// Money home screen
// Only the essentials: safe daily spending, net worth, quick add, feature shortcuts, next bill.
// Net-worth breakdown and monthly totals are on the Dashboard; all bills are in Recurring
import React, { useState } from "react";
import { TouchableOpacity, View, StyleSheet } from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Text } from "react-native-rapi-ui";
import { Ionicons } from "@expo/vector-icons";
import { MoneyParamList, MoneyNoParamScreen } from "../types/moneyNavigation";
import { useMoney } from "../hooks/MoneyProvider";
import {
  Button,
  Card,
  EmptyState,
  IconName,
  LoadingView,
  MoneyScreen,
  Muted,
  styles as ui,
  useMoneyColors,
} from "../components/MoneyUI";
import {
  addDays,
  askConfirm,
  errorText,
  formatSen,
  shortDate,
  showMessage,
} from "../hooks/moneyShared";
import { loadSampleData, markRecurringPaid } from "../hooks/moneyData";
import { useDesktopShell } from "../../../components/DesktopShell";

type MenuItem = { label: string; icon: IconName; screen: MoneyNoParamScreen };

const MENU: MenuItem[] = [
  { label: "Dashboard", icon: "stats-chart-outline", screen: "MoneyDashboard" },
  { label: "Transactions", icon: "list-outline", screen: "MoneyList" },
  { label: "Accounts", icon: "wallet-outline", screen: "MoneyAccounts" },
  { label: "Recurring", icon: "repeat-outline", screen: "MoneyRecurring" },
  { label: "Forecast", icon: "trending-up-outline", screen: "MoneyForecast" },
];

// Shown only after tapping More
const MORE_MENU: MenuItem[] = [
  { label: "Investments", icon: "pie-chart-outline", screen: "MoneyInvestments" },
  { label: "Debts", icon: "card-outline", screen: "MoneyDebts" },
  { label: "Debt planner", icon: "git-branch-outline", screen: "MoneyDebtPlanner" },
  { label: "Settings", icon: "settings-outline", screen: "MoneyPreferences" },
];

// The top card is always dark teal in both modes, so its colours are fixed here
const HERO = {
  background: "#263449",
  text: "#FFFFFF",
  muted: "#D2D9E3",
  good: "#71D3AC",
  warning: "#FFCB61",
  danger: "#FFB0A6",
};

export default function MoneyManagement ({
  navigation,
}: NativeStackScreenProps<MoneyParamList, "MoneyManagement">) {
  const money = useMoney();
  const c = useMoneyColors();
  const { forecast, worth, today } = money;
  const [loadingSample, setLoadingSample] = useState(false);
  const [showMore, setShowMore] = useState(false);
  // Phones add with the bar's bottom-right "+"; desktop has no bar, so it keeps this button
  const { isDesktopShell } = useDesktopShell();

  // Demo: this button only appears for an empty account
  const isEmpty =
    money.accounts.length === 0 &&
    money.transactions.length === 0 &&
    money.holdings.length === 0 &&
    money.debts.length === 0;

  const loadSample = async () => {
    if (!money.user) return;
    const ok = await askConfirm(
      "Load sample data?",
      "This adds 6 months of fake accounts, transactions, investments and debts to the account you are logged in with. Use it on a test account only.",
      "Load",
    );
    if (!ok) return;
    setLoadingSample(true);
    try {
      const status = await loadSampleData(money.uid, money.user, today);
      showMessage(
        "Sample data",
        status === "saved" ? "Sample data loaded." : "Still saving. It will appear when you are online.",
      );
    } catch (error) {
      showMessage("Couldn't load sample data", errorText(error));
    } finally {
      setLoadingSample(false);
    }
  };

  const upcoming = money.recurring.filter((r) => r.nextDueDate <= addDays(today, 7));
  const next = upcoming[0];

  const markPaid = async (key: string) => {
    const item = money.recurring.find((r) => r.key === key);
    if (!item || !money.user) return;
    try {
      await markRecurringPaid(money.uid, money.user, item, {
        date: today,
        plan: money.plan,
        debts: money.debts,
      });
    } catch (error) {
      alert(error instanceof Error ? error.message : "Couldn't mark as paid.");
    }
  };

  const renderHero = () => {
    let color = HERO.good;
    let icon: IconName = "checkmark-circle";
    let state = "On track";
    let lead = "You can spend up to";
    let figure = formatSen(forecast.safeDailySen);
    let unit = "a day";
    let note = "";
    if (forecast.state === "warning" && forecast.breach) {
      color = HERO.warning;
      icon = "warning";
      state = "Low balance ahead";
      lead = "Keep daily spending under";
      note = `Otherwise you fall below ${formatSen(forecast.safetyLevelSen)} on ${shortDate(forecast.breach.date)}.`;
    } else if (forecast.state === "shortfall" && forecast.shortfall) {
      color = HERO.danger;
      icon = "alert-circle";
      state = "Shortfall expected";
      lead = "You would be short by";
      figure = formatSen(forecast.shortfall.amountSen);
      unit = "";
      note = `This happens around ${shortDate(forecast.shortfall.date)}, even with no extra spending.`;
    }
    return (
      <View style={local.hero}>
        <TouchableOpacity
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityHint="Opens the forecast"
          onPress={() => navigation.navigate("MoneyForecast")}
        >
          <View style={[ui.row, { gap: 7 }]}>
            <Ionicons name={icon} size={18} color={color} />
            <Text size="sm" fontWeight="bold" style={{ color, flex: 1 }}>
              {state}
            </Text>
            <Ionicons name="chevron-forward" size={18} color={HERO.muted} />
          </View>
          <Text size="sm" style={{ color: HERO.muted, marginTop: 18 }}>
            {lead}
          </Text>
          <View style={local.figureRow}>
            <Text
              fontWeight="bold"
              adjustsFontSizeToFit
              numberOfLines={1}
              style={{ color: HERO.text, fontSize: 40, flexShrink: 1 }}
            >
              {figure}
            </Text>
            {unit ? <Text style={{ color: HERO.muted, marginBottom: 7 }}>{unit}</Text> : null}
          </View>
          {note ? (
            <Text size="sm" style={{ color: HERO.muted, marginTop: 4 }}>
              {note}
            </Text>
          ) : null}
        </TouchableOpacity>
        <TouchableOpacity
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityHint="Opens the dashboard"
          onPress={() => navigation.navigate("MoneyDashboard")}
          style={local.heroFoot}
        >
          <Text size="sm" style={{ color: HERO.muted, flex: 1 }}>
            Net worth
          </Text>
          <Text
            fontWeight="bold"
            style={{ color: worth.netWorthSen >= 0 ? HERO.text : HERO.danger }}
          >
            {formatSen(worth.netWorthSen)}
          </Text>
        </TouchableOpacity>
      </View>
    );
  };

  const tile = (label: string, icon: IconName, onPress: () => void) => (
    <TouchableOpacity
      key={label}
      activeOpacity={0.6}
      accessibilityRole="button"
      onPress={onPress}
      style={local.tile}
    >
      <Ionicons name={icon} size={26} color={c.primary} />
      <Text style={{ ...local.tileText, color: c.text }}>{label}</Text>
    </TouchableOpacity>
  );

  const renderFeatures = () => (
    <>
      {money.accounts.length > 0 && isDesktopShell && (
        <Button
          text="Add transaction"
          leftContent={<Ionicons name="add" size={20} color="#FFF" />}
          onPress={() => navigation.navigate("MoneyAdd")}
          style={{ marginVertical: 5 }}
        />
      )}
      <View style={local.grid}>
        {(showMore ? [...MENU, ...MORE_MENU] : MENU).map((m) =>
          tile(m.label, m.icon, () => navigation.navigate(m.screen as any)),
        )}
        {!showMore && tile("More", "ellipsis-horizontal", () => setShowMore(true))}
      </View>
      {showMore && (
        <TouchableOpacity
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => setShowMore(false)}
          style={{ alignSelf: "center", padding: 8, marginBottom: 8 }}
        >
          <Text size="sm" fontWeight="bold" style={{ color: c.primary }}>
            Show less
          </Text>
        </TouchableOpacity>
      )}
    </>
  );

  // Show only the next bill; the rest are in Recurring
  const renderNextDue = () => {
    const overdue = next.nextDueDate < today;
    return (
      <>
        <Card>
          <TouchableOpacity
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityHint="Opens recurring items"
            onPress={() => navigation.navigate("MoneyRecurring")}
            style={ui.spaceBetween}
          >
            <View style={{ flex: 1 }}>
              <Text fontWeight="bold" style={{ color: c.text }}>
                {next.title}
              </Text>
              <Muted style={{ marginTop: 2, ...(overdue ? { color: c.expense } : {}) }}>
                {overdue
                  ? `Overdue since ${shortDate(next.nextDueDate)}`
                  : next.nextDueDate === today
                    ? "Due today"
                    : `Due ${shortDate(next.nextDueDate)}`}
              </Muted>
            </View>
            <Text
              fontWeight="bold"
              style={{ color: next.kind === "income" ? c.income : c.text }}
            >
              {next.kind === "income" ? "+" : "-"} {formatSen(next.amountSen)}
            </Text>
          </TouchableOpacity>
          {next.nextDueDate <= today && (
            <Button
              size="sm"
              text={next.kind === "income" ? "Mark as received" : "Mark as paid"}
              outline
              style={{ marginTop: 12 }}
              onPress={() => markPaid(next.key)}
            />
          )}
        </Card>
        {upcoming.length > 1 && (
          <TouchableOpacity
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => navigation.navigate("MoneyRecurring")}
            style={{ alignSelf: "center", padding: 4 }}
          >
            <Text size="sm" fontWeight="bold" style={{ color: c.primary }}>
              {upcoming.length - 1} more due in the next 7 days
            </Text>
          </TouchableOpacity>
        )}
      </>
    );
  };

  const renderBody = () => {
    if (!money.ready) return <LoadingView message="Loading your money data..." />;

    return (
      <>
        {money.accounts.length === 0 ? (
          <EmptyState
            icon="wallet-outline"
            title="Welcome to Money Management"
            message="Start by adding where you keep your money (cash, bank or e-wallet) with its current balance."
            action={
              <>
                <Button
                  text="Add your first account"
                  onPress={() => navigation.navigate("MoneyAccountForm")}
                />
                {isEmpty && (
                  <Button
                    text={loadingSample ? "Loading..." : "Load sample data (demo)"}
                    outline
                    disabled={loadingSample}
                    onPress={loadSample}
                    style={{ marginTop: 10 }}
                  />
                )}
              </>
            }
          />
        ) : (
          renderHero()
        )}
        {renderFeatures()}
        {money.accounts.length > 0 && next && renderNextDue()}
      </>
    );
  };

  return (
    <MoneyScreen title="Money Management" onBack={() => navigation.goBack()}>
      {renderBody()}
    </MoneyScreen>
  );
}

const local = StyleSheet.create({
  hero: {
    backgroundColor: HERO.background,
    marginTop: -15,
    marginHorizontal: -15,
    marginBottom: 15,
    padding: 20,
    paddingBottom: 8,
  },
  figureRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
  },
  heroFoot: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 18,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    marginVertical: 8,
  },
  tile: {
    width: "33.333%",
    alignItems: "center",
    paddingVertical: 18,
    paddingHorizontal: 4,
  },
  tileText: {
    fontSize: 13,
    marginTop: 8,
    textAlign: "center",
  },
});
