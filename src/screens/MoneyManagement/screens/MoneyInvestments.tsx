// Investments and net worth (Innovation 2)
// Holdings' value, P/L, allocation pie; net worth = cash + investments − debts; monthly spent / saved / invested; net-worth trend
// Prices refresh on app open; pull to refresh here too
import React, { useState } from "react";
import { Dimensions, View } from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Text } from "react-native-rapi-ui";
import { Ionicons } from "@expo/vector-icons";
import { LineChart, PieChart } from "react-native-chart-kit";
import { MoneyParamList } from "../types/moneyNavigation";
import { useMoney } from "../hooks/MoneyProvider";
import {
  Button,
  Badge,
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
  addMonthsToKey,
  assetTypeColor,
  assetTypeLabel,
  formatPercent,
  formatPrice,
  formatSen,
  monthKey,
  monthLabel,
} from "../hooks/moneyShared";
import { allocation, holdingPL, monthlyFlow, portfolioTotals } from "../engines/portfolio";
import { isPriceStale } from "../engines/prices";

export function priceStatus(updatedAt: number, source: string): string {
  if (source === "fixed") return "Fixed price";
  if (!updatedAt) return "Not updated yet";
  const mins = Math.round((Date.now() - updatedAt) / 60000);
  const when =
    mins < 1
      ? "just now"
      : mins < 60
        ? `${mins} min ago`
        : mins < 60 * 24
          ? `${Math.round(mins / 60)} h ago`
          : `${Math.round(mins / 1440)} day(s) ago`;
  return `${source === "api" ? "Auto" : "Manual"} · ${when}`;
}

export default function MoneyInvestments ({
  navigation,
}: NativeStackScreenProps<MoneyParamList, "MoneyInvestments">) {
  const money = useMoney();
  const c = useMoneyColors();
  const [message, setMessage] = useState<string | null>(null);
  const width = Dimensions.get("window").width - 30;

  const totals = portfolioTotals(money.holdings);
  const slices = allocation(money.holdings);
  const thisMonth = monthKey(money.today);
  const flows = [thisMonth, addMonthsToKey(thisMonth, -1)].map((m) =>
    monthlyFlow(money.transactions, m),
  );

  const refresh = async () => {
    setMessage(null);
    const result = await money.refreshHoldingPrices(true);
    if (!result) return setMessage("Couldn't update prices. The last saved prices are shown.");
    if (result.checked === 0) {
      return setMessage("Prices are already up to date (shares and gold update once a day).");
    }
    setMessage(
      `Updated ${result.updated} of ${result.checked} price(s).` +
        (result.failed.length ? ` Kept the last price for: ${result.failed.join(", ")}.` : ""),
    );
  };

  // Net-worth trend: monthly snapshots + now
  const trend = [
    ...money.snapshots.slice(-11).map((s) => ({ label: s.key, value: s.netWorthSen })),
    { label: thisMonth, value: money.worth.netWorthSen },
  ];

  const chartConfig = {
    backgroundGradientFrom: c.card,
    backgroundGradientTo: c.card,
    decimalPlaces: 0,
    color: (opacity = 1) =>
      c.isDarkmode ? `rgba(255,255,255,${opacity})` : `rgba(0,0,0,${opacity})`,
    labelColor: () => c.muted,
  };

  const renderBody = () => {
    if (!money.ready) return <LoadingView />;
    const w = money.worth;
    return (
      <>
        <Card>
          <Muted>Net worth</Muted>
          <Text size="h2" fontWeight="bold" style={{ color: w.netWorthSen >= 0 ? c.income : c.expense }}>
            {formatSen(w.netWorthSen)}
          </Text>
          <InfoRow label="Cash & accounts" value={formatSen(w.cashSen)} />
          <InfoRow label="Investments" value={formatSen(w.investmentsSen)} />
          <InfoRow label="Debts" value={w.debtsSen > 0 ? `-${formatSen(w.debtsSen)}` : formatSen(0)} valueColor={w.debtsSen > 0 ? c.expense : undefined} />
        </Card>

        <View style={[ui.row, { marginBottom: 5 }]}>
          <Button
            text="Add holding"
            leftContent={<Ionicons name="add" size={18} color="#FFF" />}
            onPress={() => navigation.navigate("MoneyHoldingForm")}
            style={{ flex: 1 }}
          />
          <Button
            text={money.priceRefreshing ? "Updating..." : "Update prices"}
            outline
            leftContent={<Ionicons name="refresh" size={18} color={c.primary} />}
            onPress={refresh}
            disabled={money.priceRefreshing || money.holdings.length === 0}
            style={{ flex: 1 }}
          />
        </View>
        {message && <Muted style={{ marginTop: 6 }}>{message}</Muted>}

        <SectionTitle>Portfolio</SectionTitle>
        {money.holdings.length === 0 ? (
          <EmptyState
            icon="pie-chart-outline"
            title="No investments yet"
            message="Add shares, unit trusts, ASB, gold or crypto to see your profit/loss and net worth."
          />
        ) : (
          <>
            <Card>
              <InfoRow label="Market value" value={formatSen(totals.mvSen)} bold />
              <InfoRow label="Total cost" value={formatSen(totals.costSen)} />
              <InfoRow
                label="Unrealized profit / loss"
                value={`${formatSen(totals.plSen)}${
                  totals.costSen > 0 ? ` (${formatPercent((totals.plSen / totals.costSen) * 100)})` : ""
                }`}
                valueColor={totals.plSen >= 0 ? c.income : c.expense}
              />
              {totals.realisedSen !== 0 && (
                <InfoRow
                  label="Realized profit / loss"
                  value={formatSen(totals.realisedSen)}
                  valueColor={totals.realisedSen >= 0 ? c.income : c.expense}
                />
              )}
            </Card>

            {slices.length > 0 ? (
              <PieChart
                data={slices.map((s) => ({
                  // PieChart prepends the percentage itself, so only the name goes here
                  name: assetTypeLabel[s.assetType],
                  value: s.mvSen / 100,
                  color: assetTypeColor[s.assetType],
                  legendFontColor: c.text,
                  legendFontSize: 12,
                }))}
                width={width}
                height={180}
                accessor="value"
                backgroundColor="transparent"
                paddingLeft="10"
                chartConfig={chartConfig}
              />
            ) : (
              <Muted>No investments yet (market value is zero).</Muted>
            )}

            {money.holdings.map((h) => {
              const p = holdingPL(h);
              const stale = isPriceStale(h);
              return (
                <Card key={h.key} onPress={() => navigation.navigate("MoneyHoldingDetail", { holdingId: h.key })}>
                  <View style={ui.spaceBetween}>
                    <View style={{ flex: 1 }}>
                      <Text fontWeight="bold">{h.name}</Text>
                      <View style={[ui.row, { marginTop: 4 }]}>
                        <Badge text={assetTypeLabel[h.assetType]} color={assetTypeColor[h.assetType]} />
                        {h.symbol ? <Muted>{h.symbol}</Muted> : null}
                      </View>
                    </View>
                    <View style={{ alignItems: "flex-end" }}>
                      <Text fontWeight="bold">{formatSen(p.mvSen)}</Text>
                      <Text size="sm" style={{ color: p.plSen >= 0 ? c.income : c.expense }}>
                        {p.plSen >= 0 ? "+" : ""}
                        {formatSen(p.plSen)}
                        {p.plPercent !== null ? ` (${formatPercent(p.plPercent)})` : " (–)"}
                      </Text>
                    </View>
                  </View>
                  <InfoRow label="Units" value={`${h.quantity}`} />
                  <InfoRow label="Price" value={`${formatPrice(h.currentPrice)} · ${priceStatus(h.priceUpdatedAt, h.priceSource)}`} />
                  {stale && (
                    <Text size="sm" style={{ color: c.warning, marginTop: 6 }}>
                      Price is more than 7 days old – update it from the fund manager.
                    </Text>
                  )}
                </Card>
              );
            })}
          </>
        )}

        <SectionTitle>Where your income went</SectionTitle>
        {flows.map((f) => (
          <Card key={f.month}>
            <Text fontWeight="bold">{monthLabel(f.month)}</Text>
            <InfoRow label="Income" value={formatSen(f.incomeSen)} valueColor={c.income} />
            <InfoRow
              label="Spent"
              value={`${formatSen(f.spentSen)}${f.spentPct !== null ? ` (${f.spentPct.toFixed(0)}%)` : ""}`}
            />
            <InfoRow
              label="Invested (buys − sales)"
              value={`${formatSen(f.investedSen)}${f.investedPct !== null ? ` (${f.investedPct.toFixed(0)}%)` : ""}`}
            />
            <InfoRow
              label="Saved"
              value={`${formatSen(f.savedSen)}${f.savedPct !== null ? ` (${f.savedPct.toFixed(0)}%)` : ""}`}
              valueColor={f.savedSen >= 0 ? c.income : c.expense}
              bold
            />
          </Card>
        ))}

        <SectionTitle>Net worth trend</SectionTitle>
        {trend.length >= 2 ? (
          <LineChart
            data={{
              labels: trend.map((t) => monthLabel(t.label).slice(0, 3)),
              datasets: [{ data: trend.map((t) => t.value / 100), color: () => c.primary }],
            }}
            width={width}
            height={200}
            yAxisLabel="RM"
            chartConfig={chartConfig}
            bezier
            style={{ borderRadius: 10 }}
          />
        ) : (
          <Muted>
            A snapshot of your net worth is saved on the first app open of each month. The trend
            line appears after the first snapshot.
          </Muted>
        )}
      </>
    );
  };

  return (
    <MoneyScreen
      title="Investments & net worth"
      onBack={() => navigation.goBack()}
      refreshing={money.priceRefreshing}
      onRefresh={refresh}
    >
      {renderBody()}
    </MoneyScreen>
  );
}
