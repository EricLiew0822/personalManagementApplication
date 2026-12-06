// 30-day cash-flow forecast (Innovation 1)
// Projects each day's balance from current balance + recurring items + ADS,
// shown as a calendar and line chart; marks the lowest day and first breach, and the safe daily spending
import React, { useMemo, useState } from "react";
import { TouchableOpacity, View, StyleSheet, useWindowDimensions } from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Text } from "react-native-rapi-ui";
import { LineChart } from "react-native-chart-kit";
import { MoneyParamList } from "../types/moneyNavigation";
import { useMoney } from "../hooks/MoneyProvider";
import {
  Button,
  Banner,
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
import { WEEKDAYS, formatSen, longDate, parseDate, shortDate } from "../hooks/moneyShared";
import AdviceBox from "../components/MoneyAdviceBox";
import { explainWithAI } from "../engines/ai";
import {
  buildForecastSummary,
  buildForecastTemplate,
  scheduledTotals,
  toRM,
} from "../engines/summaries";
import { FORECAST_DAYS, ForecastDay } from "../engines/forecast";
import { useAppPreferences } from "../../../provider/AppPreferencesProvider";

// Short amounts for calendar cells: 1234.5 → "1.2k"
function compactRM(sen: number): string {
  const v = sen / 100;
  const abs = Math.abs(v);
  const text = abs >= 1000 ? `${(abs / 1000).toFixed(1)}k` : abs.toFixed(0);
  return `${v < 0 ? "-" : ""}${text}`;
}

export default function MoneyForecast({
  navigation,
}: NativeStackScreenProps<MoneyParamList, "MoneyForecast">) {
  const money = useMoney();
  const c = useMoneyColors();
  const { currencyOption, tr } = useAppPreferences();
  const { width: windowWidth } = useWindowDimensions();
  const f = money.forecast;
  const [selected, setSelected] = useState<string | null>(null);
  const [chartContainerWidth, setChartContainerWidth] = useState<number>(0);

  const fallbackChartWidth = Math.max(240, Math.min(windowWidth - 48, 1072));
  const chartWidth =
    chartContainerWidth > 0 ? Math.max(220, chartContainerWidth) : fallbackChartWidth;

  const selectedDay = f.series.find((d) => d.date === selected) ?? null;

  // Calendar: pad the first row so dates line up with weekdays
  const calendarCells = useMemo(() => {
    if (f.series.length === 0) return [];
    const offset = parseDate(f.series[0].date).getDay();
    const blanks: (ForecastDay | null)[] = Array(offset).fill(null);
    return [...blanks, ...f.series];
  }, [f.series]);

  const totals = useMemo(() => scheduledTotals(f), [f]);

  // The AI summary (numbers and dates only) and rule template are built in engines/summaries.ts
  const buildSummary = () => buildForecastSummary(f, money.spending);
  const template = () => buildForecastTemplate(f);

  const renderState = () => {
    if (f.state === "warning" && f.breach && f.lowest) {
      return (
        <Banner icon="warning-outline" color={c.warning} title="Low balance ahead">
          <Text size="sm" style={{ marginTop: 4 }}>
            Your balance is expected to fall below {formatSen(f.safetyLevelSen)} on{" "}
            {shortDate(f.breach.date)} and reach {formatSen(f.lowest.balanceSen)} on{" "}
            {shortDate(f.lowest.date)}. Keep daily spending under{" "}
            <Text size="sm" fontWeight="bold">
              {formatSen(f.safeDailySen)}
            </Text>{" "}
            to stay above {formatSen(f.safetyLevelSen)}.
          </Text>
        </Banner>
      );
    }
    if (f.state === "shortfall" && f.shortfall) {
      return (
        <Banner icon="alert-circle-outline" color={c.expense} title="Shortfall expected">
          <Text size="sm" style={{ marginTop: 4 }}>
            Even if you spend nothing extra, your balance would be{" "}
            <Text size="sm" fontWeight="bold">
              {formatSen(f.shortfall.amountSen)}
            </Text>{" "}
            below {formatSen(f.safetyLevelSen)} around {shortDate(f.shortfall.date)}. Move a
            bill, add income or lower your safety level.
          </Text>
        </Banner>
      );
    }
    return (
      <Banner icon="checkmark-circle-outline" color={c.income} title="On track">
        <Text size="sm" style={{ marginTop: 4 }}>
          Your balance stays above {formatSen(f.safetyLevelSen)} for the next {FORECAST_DAYS} days.
          You can spend up to {formatSen(f.safeDailySen)} a day.
        </Text>
      </Banner>
    );
  };

  const renderBody = () => {
    if (!money.ready) return <LoadingView />;
    if (money.accounts.length === 0) {
      return (
        <EmptyState
          icon="trending-up-outline"
          title="No accounts yet"
          message="The forecast starts from your current balance. Add an account first."
          action={<Button text="Add account" onPress={() => navigation.navigate("MoneyAccountForm")} />}
        />
      );
    }

    const labels = f.series.map((d, i) => (i % 7 === 0 ? shortDate(d.date) : ""));
    const balances = f.series.map((d) => toRM(d.balanceSen));
    const safetyLine = f.series.map(() => toRM(f.safetyLevelSen));

    return (
      <>
        {renderState()}
        {f.overdueCount > 0 && (
          <Banner icon="time-outline" color={c.expense} title={`${f.overdueCount} overdue item(s)`}>
            <Text size="sm" style={{ marginTop: 4 }}>
              Unpaid items are placed on tomorrow so they are not forgotten.{" "}
              <Text size="sm" fontWeight="bold" style={{ color: c.primary }} onPress={() => navigation.navigate("MoneyRecurring")}>
                Mark them as paid
              </Text>
            </Text>
          </Banner>
        )}

        <Card>
          <InfoRow label="Balance today (B₀)" value={formatSen(f.startBalanceSen)} bold />
          <InfoRow label="Average daily spending" value={formatSen(f.adsSen)} />
          <InfoRow
            label="Safe daily spending"
            value={f.safeDailySen >= 0 ? formatSen(f.safeDailySen) : "None – shortfall"}
            valueColor={f.safeDailySen >= 0 ? c.income : c.expense}
            bold
          />
          <InfoRow label="Safety level" value={formatSen(f.safetyLevelSen)} />
          {f.lowest && (
            <InfoRow
              label="Lowest day"
              value={`${formatSen(f.lowest.balanceSen)} on ${shortDate(f.lowest.date)}`}
              valueColor={f.lowest.balanceSen < f.safetyLevelSen ? c.expense : undefined}
            />
          )}
          <InfoRow label="Scheduled income (30 days)" value={formatSen(totals.inSen)} valueColor={c.income} />
          <InfoRow label="Scheduled bills (30 days)" value={formatSen(totals.outSen)} valueColor={c.expense} />
          <View style={[ui.row, { marginTop: 10 }]}>
            <Button size="sm" text="Recurring items" onPress={() => navigation.navigate("MoneyRecurring")} style={{ flex: 1 }} />
            <Button size="sm" text="Safety level" onPress={() => navigation.navigate("MoneyPreferences")} style={{ flex: 1 }} />
          </View>
        </Card>

        <AdviceBox
          onExplain={() =>
            explainWithAI(money.uid, money.settings, "forecast", buildSummary(), template())
          }
        />

        <SectionTitle>Expected balance</SectionTitle>
        <View
          style={[
            local.chartCard,
            { backgroundColor: c.card, borderColor: c.border },
          ]}
        >
          <View
            style={local.chartMeasureWrap}
            onLayout={(e) => {
              const measured = Math.floor(e.nativeEvent.layout.width);
              if (measured > 0 && measured !== chartContainerWidth) {
                setChartContainerWidth(measured);
              }
            }}
          >
            <LineChart
              data={{
                labels,
                datasets: [
                  { data: balances, color: () => c.primary, strokeWidth: 2 },
                  { data: safetyLine, color: () => c.expense, strokeWidth: 1, withDots: false },
                ],
                legend: [tr("Balance"), tr("Safety level")],
              }}
              width={chartWidth}
              height={220}
              yAxisLabel=""
              formatYLabel={(rawVal) => {
                const num = Number(rawVal);
                if (!Number.isFinite(num)) return rawVal;
                const abs = Math.abs(num);
                const compact =
                  abs >= 10000
                    ? `${(abs / 1000).toFixed(1)}k`
                    : Math.round(abs).toString();
                return `${num < 0 ? "-" : ""}${currencyOption.symbol}${compact}`;
              }}
              withDots={false}
              withVerticalLines={false}
              chartConfig={{
                backgroundGradientFrom: c.card,
                backgroundGradientTo: c.card,
                decimalPlaces: 0,
                color: (opacity = 1) => (c.isDarkmode ? `rgba(255,255,255,${opacity})` : `rgba(0,0,0,${opacity})`),
                labelColor: () => c.muted,
                propsForBackgroundLines: { strokeDasharray: "", stroke: c.border },
              }}
              style={local.chart}
            />
          </View>
        </View>

        <SectionTitle>Next {FORECAST_DAYS} days</SectionTitle>
        <View style={local.weekRow}>
          {WEEKDAYS.map((w) => (
            <Text key={w} size="sm" style={{ ...local.weekday, color: c.muted }}>
              {w}
            </Text>
          ))}
        </View>
        <View style={local.grid}>
          {calendarCells.map((d, i) => {
            if (!d) return <View key={`blank-${i}`} style={local.cell} />;
            const below = d.balanceSen < f.safetyLevelSen;
            const isLowest = f.lowest?.date === d.date;
            const isBreach = f.breach?.date === d.date;
            const isSelected = selected === d.date;
            const day = parseDate(d.date).getDate();
            return (
              <TouchableOpacity
                key={d.date}
                style={local.cell}
                onPress={() => setSelected(isSelected ? null : d.date)}
              >
                <View
                  style={[
                    local.cellInner,
                    {
                      backgroundColor: below ? (d.balanceSen < 0 ? "#F8D7DA" : "#FFF0C2") : c.subtle,
                      borderColor: isSelected ? c.primary : isLowest ? c.expense : isBreach ? c.warning : "transparent",
                    },
                  ]}
                >
                  <Text size="sm" fontWeight="bold" style={{ color: below ? "#12262E" : c.text }}>
                    {day === 1 || d.day === 1 ? shortDate(d.date) : day}
                  </Text>
                  <Text style={{ ...local.cellAmount, color: below ? "#A8231B" : c.muted }}>
                    {compactRM(d.balanceSen)}
                  </Text>
                  {d.events.length > 0 && (
                    <View style={local.dots}>
                      {d.events.slice(0, 3).map((e, j) => (
                        <View
                          key={j}
                          style={[local.dot, { backgroundColor: e.kind === "income" ? c.income : c.expense }]}
                        />
                      ))}
                    </View>
                  )}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
        <Muted style={{ marginTop: 6 }}>
          Yellow = below safety level, red = below zero. Dots = scheduled income (green) or bills
          (red). Tap a day for details.
        </Muted>

        {selectedDay && (
          <Card style={{ marginTop: 12 }}>
            <Text fontWeight="bold">{longDate(selectedDay.date)}</Text>
            <InfoRow label="Expected balance" value={formatSen(selectedDay.balanceSen)} bold />
            <InfoRow label="Daily spending (ADS)" value={`-${formatSen(f.adsSen)}`} />
            {selectedDay.events.map((e, i) => (
              <InfoRow
                key={i}
                label={`${e.title}${e.overdue ? " (overdue)" : ""}`}
                value={`${e.kind === "income" ? "+" : "-"}${formatSen(e.amountSen)}`}
                valueColor={e.kind === "income" ? c.income : c.expense}
              />
            ))}
            {selectedDay.events.length === 0 && <Muted style={{ marginTop: 6 }}>No scheduled items.</Muted>}
          </Card>
        )}
      </>
    );
  };

  return (
    <MoneyScreen title="Cash flow forecast" onBack={() => navigation.goBack()}>
      {renderBody()}
    </MoneyScreen>
  );
}

const local = StyleSheet.create({
  chartCard: {
    width: "100%",
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 8,
    paddingHorizontal: 8,
    marginBottom: 12,
    overflow: "hidden",
  },
  chartMeasureWrap: {
    width: "100%",
    overflow: "hidden",
  },
  chart: {
    borderRadius: 10,
    alignSelf: "center",
  },
  weekRow: {
    flexDirection: "row",
  },
  weekday: {
    width: `${100 / 7}%`,
    textAlign: "center",
    marginBottom: 4,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  cell: {
    width: `${100 / 7}%`,
    padding: 2,
  },
  cellInner: {
    borderRadius: 6,
    borderWidth: 2,
    paddingVertical: 4,
    alignItems: "center",
    minHeight: 54,
  },
  cellAmount: {
    fontSize: 10,
    marginTop: 2,
  },
  dots: {
    flexDirection: "row",
    gap: 2,
    marginTop: 3,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
});
