// Dashboard: a month's income, spending, categories, 6-month trend and net worth; printable / PDF
// The print layout (engines/dashboardReport.ts) mirrors this screen; keep them in sync
import React, { useMemo, useState } from "react";
import { Platform, StyleSheet, TouchableOpacity, View } from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Text } from "react-native-rapi-ui";
import { Ionicons } from "@expo/vector-icons";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { MoneyParamList } from "../types/moneyNavigation";
import { useMoney } from "../hooks/MoneyProvider";
import {
  Button,
  Card,
  EmptyState,
  InfoRow,
  LoadingView,
  MoneyScreen,
  Muted,
  SectionTitle,
  styles as ui,
  useMoneyColors,
} from "../components/MoneyUI";
import {
  MONTH_NAMES,
  addMonthsToKey,
  errorText,
  formatSen,
  monthKey,
  monthLabel,
  shortDate,
  showMessage,
} from "../hooks/moneyShared";
import { MonthFlow, axisText, buildDashboard, niceMax } from "../engines/dashboard";
import { buildDashboardHtml } from "../engines/dashboardReport";

const PLOT_HEIGHT = 150;

// On web expo-print ignores html and prints the whole page, so print the report via a hidden iframe
function printOnWeb(html: string) {
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0;right:0;bottom:0";
  frame.onload = () => {
    const win = frame.contentWindow;
    if (!win) return frame.remove();
    win.onafterprint = () => frame.remove();
    win.focus();
    win.print();
  };
  frame.srcdoc = html;
  document.body.appendChild(frame);
}

// Income vs spending: two bars per month; tap a month to see its figures
function TrendChart({
  trend,
  shownMonth,
  onSelect,
}: {
  trend: MonthFlow[];
  shownMonth: string;
  onSelect: (month: string) => void;
}) {
  const c = useMoneyColors();
  const incomeColor = c.chartIncome;
  const spentColor = c.chartSpent;

  const shown = trend.find((m) => m.month === shownMonth) ?? trend[trend.length - 1];
  const max = niceMax(
    Math.max(...trend.map((m) => Math.max(m.incomeSen, m.spentSen))) / 100,
  );
  const height = (sen: number) => (sen / 100 / max) * PLOT_HEIGHT;

  return (
    <View>
      <View style={[ui.row, { marginBottom: 10 }]}>
        <View style={[local.key, { backgroundColor: incomeColor }]} />
        <Text size="sm">Income</Text>
        <View style={[local.key, { backgroundColor: spentColor, marginLeft: 8 }]} />
        <Text size="sm">Spent</Text>
      </View>

      <View style={{ flexDirection: "row" }}>
        {/* Y axis */}
        <View style={local.axis}>
          {[4, 3, 2, 1, 0].map((i) => (
            <Text
              key={i}
              style={{ ...local.axisText, color: c.muted, top: PLOT_HEIGHT * (1 - i / 4) - 8 }}
            >
              {axisText((max * i) / 4, max)}
            </Text>
          ))}
        </View>

        <View style={{ flex: 1 }}>
          {/* Grid lines */}
          {[0, 1, 2, 3, 4].map((i) => (
            <View
              key={i}
              style={[local.gridLine, { top: (PLOT_HEIGHT * i) / 4, backgroundColor: c.border }]}
            />
          ))}
          <View style={{ flexDirection: "row" }}>
            {trend.map((m) => {
              const active = m.month === shown.month;
              return (
                <TouchableOpacity
                  key={m.month}
                  activeOpacity={0.6}
                  onPress={() => onSelect(m.month)}
                  accessibilityLabel={`${monthLabel(m.month)}: income ${formatSen(m.incomeSen)}, spent ${formatSen(m.spentSen)}`}
                  style={{ flex: 1 }}
                >
                  <View style={local.columns}>
                    <View style={[local.column, { height: height(m.incomeSen), backgroundColor: incomeColor }]} />
                    <View style={[local.column, { height: height(m.spentSen), backgroundColor: spentColor }]} />
                  </View>
                  <Text
                    fontWeight={active ? "bold" : "regular"}
                    style={{ ...local.monthText, color: active ? c.text : c.muted }}
                  >
                    {MONTH_NAMES[Number(m.month.slice(5)) - 1]}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>

      <Text fontWeight="bold" style={{ marginTop: 12 }}>
        {monthLabel(shown.month)}
      </Text>
      <InfoRow label="Income" value={formatSen(shown.incomeSen)} />
      <InfoRow label="Spent" value={formatSen(shown.spentSen)} />
      <InfoRow label="Invested (net)" value={formatSen(shown.investedSen)} />
      <InfoRow label="Saved" value={formatSen(shown.savedSen)} bold />
      <Muted style={{ marginTop: 6 }}>Tap a month to see its numbers.</Muted>
    </View>
  );
}

export default function MoneyDashboard({
  navigation,
}: NativeStackScreenProps<MoneyParamList, "MoneyDashboard">) {
  const money = useMoney();
  const c = useMoneyColors();
  const { displayName } = money;
  const barColor = c.chartIncome;

  const thisMonth = monthKey(money.today);
  const [month, setMonth] = useState<string>(thisMonth);
  // Month shown under the trend chart; defaults to the selected month. Printing uses the same month
  const [shownMonth, setShownMonth] = useState<string>(thisMonth);
  const changeMonth = (next: string) => {
    setMonth(next);
    setShownMonth(next);
  };
  const [busy, setBusy] = useState<"print" | "pdf" | null>(null);

  const data = useMemo(
    () =>
      buildDashboard({
        month,
        today: money.today,
        transactions: money.transactions,
        worth: money.worth,
      }),
    [month, money.today, money.transactions, money.worth],
  );

  // Print: open the system print dialog (printer or save as PDF)
  const print = async () => {
    setBusy("print");
    try {
      const html = buildDashboardHtml(data, displayName, shownMonth);
      if (Platform.OS === "web") printOnWeb(html);
      else await Print.printAsync({ html });
    } catch (error) {
      // iPhone throws when the print dialog is cancelled; no message needed
      if (!/did not complete|cancel/i.test(errorText(error))) {
        showMessage("Couldn't print", errorText(error));
      }
    } finally {
      setBusy(null);
    }
  };

  // Share PDF: generate the file, then open the share sheet
  const sharePdf = async () => {
    setBusy("pdf");
    try {
      const { uri } = await Print.printToFileAsync({
        html: buildDashboardHtml(data, displayName, shownMonth),
      });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { UTI: ".pdf", mimeType: "application/pdf" });
      } else {
        showMessage("PDF created", uri);
      }
    } catch (error) {
      showMessage("Couldn't create the PDF", errorText(error));
    } finally {
      setBusy(null);
    }
  };

  const tile = (label: string, value: string, note: string) => (
    <View style={[local.tile, { backgroundColor: c.card, borderColor: c.border }]}>
      <Muted>{label}</Muted>
      <Text fontWeight="bold" size="lg" style={{ marginVertical: 2 }}>
        {value}
      </Text>
      <Muted>{note}</Muted>
    </View>
  );

  const ofIncome = (pct: number | null) =>
    pct === null ? "No income yet" : `${pct.toFixed(0)}% of income`;

  const renderBody = () => {
    if (!money.ready) return <LoadingView message="Loading your dashboard..." />;
    if (money.accounts.length === 0 && money.transactions.length === 0) {
      return (
        <EmptyState
          icon="stats-chart-outline"
          title="Nothing to show yet"
          message="Add an account and some transactions, then your dashboard will appear here."
          action={
            <Button text="Add account" onPress={() => navigation.navigate("MoneyAccountForm")} />
          }
        />
      );
    }

    const biggest = data.categories[0]?.sen ?? 0;
    const atCurrentMonth = month >= thisMonth;

    return (
      <>
        {/* Month picker */}
        <View style={[ui.spaceBetween, { marginBottom: 12 }]}>
          <TouchableOpacity
            onPress={() => changeMonth(addMonthsToKey(month, -1))}
            hitSlop={10}
            style={local.arrow}
            accessibilityLabel="Previous month"
          >
            <Ionicons name="chevron-back" size={22} color={c.text} />
          </TouchableOpacity>
          <Text fontWeight="bold" size="lg">
            {data.monthText}
          </Text>
          <TouchableOpacity
            onPress={() => changeMonth(addMonthsToKey(month, 1))}
            disabled={atCurrentMonth}
            hitSlop={10}
            style={[local.arrow, atCurrentMonth && { opacity: 0.25 }]}
            accessibilityLabel="Next month"
          >
            <Ionicons name="chevron-forward" size={22} color={c.text} />
          </TouchableOpacity>
        </View>

        {/* Print */}
        <View style={[ui.row, { marginBottom: 15 }]}>
          <Button
            text={busy === "print" ? "Opening..." : "Print dashboard"}
            leftContent={<Ionicons name="print-outline" size={18} color="#FFF" />}
            onPress={print}
            disabled={busy !== null}
            style={{ flex: 1 }}
          />
          {Platform.OS !== "web" && (
            <Button
              text={busy === "pdf" ? "Creating..." : "Share PDF"}
              outline
              leftContent={<Ionicons name="share-outline" size={18} color={c.primary} />}
              onPress={sharePdf}
              disabled={busy !== null}
              style={{ flex: 1 }}
            />
          )}
        </View>

        {/* Key figures */}
        <View style={local.tiles}>
          {tile("Income", formatSen(data.flow.incomeSen), `${data.transactionCount} transaction(s)`)}
          {tile(
            "Spent",
            formatSen(data.flow.spentSen),
            data.spentChangePct === null
              ? "Nothing to compare"
              : `${data.spentChangePct >= 0 ? "+" : "-"}${Math.abs(data.spentChangePct).toFixed(0)}% vs last month`,
          )}
          {tile("Invested (net)", formatSen(data.flow.investedSen), ofIncome(data.flow.investedPct))}
          {tile("Saved", formatSen(data.flow.savedSen), ofIncome(data.flow.savedPct))}
        </View>

        {/* Trend */}
        <SectionTitle>Income and spending (RM)</SectionTitle>
        <Card>
          <TrendChart trend={data.trend} shownMonth={shownMonth} onSelect={setShownMonth} />
        </Card>

        {/* Categories */}
        <SectionTitle>Spending by category</SectionTitle>
        <Card>
          {data.categories.length === 0 ? (
            <Muted>No spending in this month.</Muted>
          ) : (
            data.categories.map((item) => (
              <View key={item.name} style={{ marginBottom: 12 }}>
                <View style={ui.spaceBetween}>
                  <Text size="sm" style={{ flex: 1 }}>
                    {item.name}
                  </Text>
                  <Text size="sm" fontWeight="bold">
                    {formatSen(item.sen)}
                  </Text>
                  <Muted style={local.share}>{`${item.percent.toFixed(0)}%`}</Muted>
                </View>
                <View style={[local.track, { backgroundColor: c.subtle }]}>
                  <View
                    style={[
                      local.fill,
                      {
                        backgroundColor: barColor,
                        width: `${biggest > 0 ? (item.sen / biggest) * 100 : 0}%`,
                      },
                    ]}
                  />
                </View>
              </View>
            ))
          )}
        </Card>

        {/* Largest expenses */}
        <SectionTitle>Largest expenses</SectionTitle>
        <Card>
          {data.topExpenses.length === 0 ? (
            <Muted>No spending in this month.</Muted>
          ) : (
            data.topExpenses.map((t) => (
              <InfoRow
                key={t.key}
                label={`${shortDate(t.date)}  ${t.title || t.category || "-"}`}
                value={formatSen(t.amountSen)}
              />
            ))
          )}
        </Card>

        {/* Today's position */}
        <SectionTitle>Net worth today</SectionTitle>
        <Card>
          <InfoRow label="Cash & accounts" value={formatSen(data.worth.cashSen)} />
          <InfoRow label="Investments" value={formatSen(data.worth.investmentsSen)} />
          <InfoRow label="Debts" value={formatSen(-data.worth.debtsSen)} />
          <InfoRow label="Net worth" value={formatSen(data.worth.netWorthSen)} bold />
        </Card>
      </>
    );
  };

  return (
    <MoneyScreen title="Dashboard" onBack={() => navigation.goBack()}>
      {renderBody()}
    </MoneyScreen>
  );
}

const local = StyleSheet.create({
  arrow: {
    padding: 6,
  },
  tiles: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: 10,
  },
  tile: {
    width: "48.5%",
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
  },
  key: {
    width: 10,
    height: 10,
    borderRadius: 2,
  },
  axis: {
    width: 46,
    height: PLOT_HEIGHT,
  },
  axisText: {
    position: "absolute",
    right: 8,
    fontSize: 11,
    lineHeight: 16,
  },
  gridLine: {
    position: "absolute",
    left: 0,
    right: 0,
    height: StyleSheet.hairlineWidth,
  },
  columns: {
    height: PLOT_HEIGHT,
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "center",
    gap: 2,
  },
  column: {
    width: "34%",
    maxWidth: 20,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
  },
  monthText: {
    fontSize: 12,
    textAlign: "center",
    marginTop: 6,
  },
  share: {
    width: 40,
    textAlign: "right",
  },
  track: {
    height: 10,
    borderRadius: 4,
    marginTop: 5,
    overflow: "hidden",
  },
  fill: {
    height: 10,
    borderTopRightRadius: 4,
    borderBottomRightRadius: 4,
  },
});
