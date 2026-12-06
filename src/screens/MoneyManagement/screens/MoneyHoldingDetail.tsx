// Holding detail: buy more (weighted average cost), sell (realised P/L, no overselling), update price, related transactions
// Price changes only touch currentPrice / priceSource / priceUpdatedAt; no transaction or balance change
import React, { useState } from "react";
import { View } from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Text } from "react-native-rapi-ui";
import { MoneyParamList } from "../types/moneyNavigation";
import { useMoney } from "../hooks/MoneyProvider";
import {
  TextInput,
  Button,
  Badge,
  Card,
  ChipGroup,
  EmptyState,
  InfoRow,
  Label,
  LoadingView,
  MoneyScreen,
  Muted,
  SectionTitle,
  styles as ui,
  useMoneyColors,
} from "../components/MoneyUI";
import {
  assetTypeColor,
  assetTypeLabel,
  confirmAction,
  errorText,
  formatPercent,
  formatPrice,
  formatSen,
  isValidDateStr,
  parseSen,
  shortDate,
} from "../hooks/moneyShared";
import {
  buyMore,
  deleteHolding,
  sellUnits,
  updateHoldingInfo,
  updateHoldingPrice,
} from "../hooks/moneyData";
import { applySell, holdingPL } from "../engines/portfolio";
import { isPriceStale } from "../engines/prices";
import { priceStatus } from "./MoneyInvestments";
import { autoPriceAvailable } from "./MoneyHoldingForm";

type Action = "buy" | "sell" | "price";
const NO_ACCOUNT = "__none__";

export default function MoneyHoldingDetail({
  navigation,
  route,
}: NativeStackScreenProps<MoneyParamList, "MoneyHoldingDetail">) {
  const money = useMoney();
  const c = useMoneyColors();
  const h = money.holdings.find((x) => x.key === route.params.holdingId);

  const [action, setAction] = useState<Action>("buy");
  const [qty, setQty] = useState("");
  const [price, setPrice] = useState("");
  const [fee, setFee] = useState("0.00");
  const [date, setDate] = useState(money.today);
  const [accountId, setAccountId] = useState<string>(money.accounts[0]?.key ?? NO_ACCOUNT);
  const [newPrice, setNewPrice] = useState("");
  const [symbol, setSymbol] = useState(h?.symbol ?? "");
  const [busy, setBusy] = useState(false);

  if (!money.ready) {
    return (
      <MoneyScreen title="Holding" onBack={() => navigation.goBack()}>
        <LoadingView />
      </MoneyScreen>
    );
  }
  if (!h) {
    return (
      <MoneyScreen title="Holding" onBack={() => navigation.goBack()}>
        <EmptyState icon="alert-circle-outline" title="Holding not found" message="It may have been deleted." />
      </MoneyScreen>
    );
  }

  const p = holdingPL(h);
  const isAsb = h.assetType === "asb";
  const history = money.transactions.filter((t) => t.holdingId === h.key);
  const unit = h.assetType === "gold" ? "gram" : "unit";

  const q = Number(qty);
  const pr = isAsb ? 1 : Number(price);
  const feeSen = parseSen(fee || "0");

  // Sell preview
  let sellPreview: { realisedSen: number; cashSen: number } | null = null;
  let sellError: string | null = null;
  if (action === "sell" && q > 0 && pr > 0 && feeSen !== null) {
    try {
      const r = applySell(h, q, pr, feeSen);
      sellPreview = { realisedSen: r.realisedSen, cashSen: r.cashSen };
    } catch (error) {
      sellError = errorText(error);
    }
  }

  const trade = async () => {
    if (!money.user) return;
    if (!(q > 0)) return alert("Quantity must be more than 0.");
    if (!(pr > 0)) return alert("Please enter the price per unit.");
    if (feeSen === null || feeSen < 0) return alert("Please enter a valid fee.");
    if (!isValidDateStr(date) || date > money.today) return alert("Please enter a valid date (not in the future).");
    const linked = accountId === NO_ACCOUNT ? null : accountId;

    setBusy(true);
    try {
      if (action === "buy") {
        const cost = Math.round(q * pr * 100) + feeSen;
        const acc = money.accounts.find((a) => a.key === linked);
        if (acc && cost > acc.balanceSen) {
          alert(`${acc.name} only has ${formatSen(acc.balanceSen)}.`);
          return;
        }
        await buyMore(money.uid, money.user, h, q, pr, feeSen, date, linked);
        alert(`Bought ${q} ${unit}(s). Cost ${formatSen(cost)}.`);
      } else {
        const result = await sellUnits(money.uid, money.user, h, q, pr, feeSen, date, linked);
        alert(`Sold ${q} ${unit}(s). Realised ${result.realisedSen >= 0 ? "profit" : "loss"}: ${formatSen(result.realisedSen)}.`);
      }
      setQty("");
      setPrice("");
      setFee("0.00");
    } catch (error) {
      alert(errorText(error)); // e.g. "You can't sell more units than you hold"
    } finally {
      setBusy(false);
    }
  };

  const savePrice = async () => {
    const value = Number(newPrice);
    if (!(value > 0)) return alert("Please enter a valid price.");
    setBusy(true);
    try {
      // Manually entered price: source becomes manual (no longer overwritten by the API)
      await updateHoldingPrice(money.uid, h.key, value, "manual");
      setNewPrice("");
    } catch (error) {
      alert(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const switchToAuto = async () => {
    if (!symbol.trim() && h.assetType !== "gold") return alert("Please enter the symbol first.");
    setBusy(true);
    try {
      // priceUpdatedAt = 0: fetch a price on the next refresh
      await updateHoldingInfo(money.uid, h.key, {
        symbol: symbol.trim(),
        priceSource: "api",
        priceUpdatedAt: 0,
      });
      const result = await money.refreshHoldingPrices(true);
      if (result && result.failed.length > 0) {
        alert("Couldn't fetch the price right now. Check the symbol; the last price is kept.");
      }
    } catch (error) {
      alert(errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const remove = () =>
    confirmAction(
      "Delete holding?",
      `"${h.name}" will be removed from your portfolio. Linked transactions stay in your history.`,
      async () => {
        try {
          await deleteHolding(money.uid, h.key);
          navigation.goBack();
        } catch (error) {
          alert(errorText(error));
        }
      },
    );

  const accountOptions = [
    { label: "Don't link", value: NO_ACCOUNT },
    ...money.accounts.map((a) => ({ label: a.name, value: a.key })),
  ];

  return (
    <MoneyScreen title={h.name} onBack={() => navigation.goBack()}>
      <Card>
        <View style={ui.spaceBetween}>
          <Badge text={assetTypeLabel[h.assetType]} color={assetTypeColor[h.assetType]} />
          {h.symbol ? <Muted>{h.symbol}</Muted> : null}
        </View>
        <Text size="h3" fontWeight="bold" style={{ marginTop: 8 }}>
          {formatSen(p.mvSen)}
        </Text>
        <Text style={{ color: p.plSen >= 0 ? c.income : c.expense }}>
          {p.plSen >= 0 ? "+" : ""}
          {formatSen(p.plSen)} {p.plPercent !== null ? `(${formatPercent(p.plPercent)})` : "(–)"}
        </Text>
        <InfoRow label={h.assetType === "gold" ? "Grams" : "Units"} value={String(h.quantity)} />
        <InfoRow label="Total cost" value={formatSen(h.totalCostSen)} />
        <InfoRow label={`Average cost / ${unit}`} value={`RM ${p.avgCost.toFixed(4)}`} />
        <InfoRow label={`Current price / ${unit}`} value={formatPrice(h.currentPrice)} />
        <InfoRow label="Price status" value={priceStatus(h.priceUpdatedAt, h.priceSource)} />
        {h.realisedPLSen !== 0 && (
          <InfoRow
            label="Realized profit / loss"
            value={formatSen(h.realisedPLSen)}
            valueColor={h.realisedPLSen >= 0 ? c.income : c.expense}
          />
        )}
        {isPriceStale(h) && (
          <Text size="sm" style={{ color: c.warning, marginTop: 6 }}>
            Price is more than 7 days old – update it below.
          </Text>
        )}
      </Card>

      <SectionTitle>Actions</SectionTitle>
      <ChipGroup
        options={[
          { label: "Buy more", value: "buy" as Action },
          { label: "Sell", value: "sell" as Action },
          ...(isAsb ? [] : [{ label: "Update price", value: "price" as Action }]),
        ]}
        value={action}
        onChange={setAction}
      />

      {action !== "price" ? (
        <>
          <Label>{h.assetType === "gold" ? "Grams" : "Units"}</Label>
          <TextInput value={qty} keyboardType="decimal-pad" onChangeText={setQty} placeholder={action === "sell" ? `Up to ${h.quantity}` : "e.g. 100"} />
          {!isAsb && (
            <>
              <Label>Price per {unit} (RM)</Label>
              <TextInput value={price} keyboardType="decimal-pad" onChangeText={setPrice} placeholder={String(h.currentPrice)} />
            </>
          )}
          <Label>Fees (RM)</Label>
          <TextInput value={fee} keyboardType="decimal-pad" onChangeText={setFee} />
          <Label>Date</Label>
          <TextInput value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" />
          <Label>{action === "buy" ? "Paid from" : "Money goes to"}</Label>
          <ChipGroup options={accountOptions} value={accountId} onChange={setAccountId} />

          {action === "buy" && q > 0 && pr > 0 && feeSen !== null && (
            <Card style={{ marginTop: 12 }}>
              <InfoRow label="Cost" value={formatSen(Math.round(q * pr * 100) + feeSen)} />
              <InfoRow
                label="New average cost"
                value={`RM ${((h.totalCostSen + Math.round(q * pr * 100) + feeSen) / 100 / (h.quantity + q)).toFixed(4)}`}
              />
            </Card>
          )}
          {sellPreview && (
            <Card style={{ marginTop: 12 }}>
              <InfoRow label="You receive" value={formatSen(sellPreview.cashSen)} />
              <InfoRow
                label="Realized profit / loss"
                value={formatSen(sellPreview.realisedSen)}
                valueColor={sellPreview.realisedSen >= 0 ? c.income : c.expense}
              />
            </Card>
          )}
          {sellError && <Text size="sm" style={{ color: c.expense, marginTop: 10 }}>{sellError}</Text>}

          <Button
            text={busy ? "Saving..." : action === "buy" ? "Buy" : "Sell"}
            status={action === "sell" ? "danger" : "primary"}
            onPress={trade}
            disabled={busy || !!sellError}
            style={{ marginTop: 15 }}
          />
        </>
      ) : (
        <>
          <Label>New price per {unit} (RM)</Label>
          <TextInput value={newPrice} keyboardType="decimal-pad" onChangeText={setNewPrice} placeholder={String(h.currentPrice)} />
          <Muted style={{ marginTop: 6 }}>
            Changing the price only changes the value and profit/loss. No transaction is created.
          </Muted>
          <Button text={busy ? "Saving..." : "Save price"} onPress={savePrice} disabled={busy} style={{ marginTop: 12 }} />

          {autoPriceAvailable(h.assetType) && h.priceSource !== "api" && (
            <Card style={{ marginTop: 15 }}>
              <Text fontWeight="bold">Update automatically</Text>
              {h.assetType !== "gold" && (
                <>
                  <Label>Symbol</Label>
                  <TextInput value={symbol} autoCapitalize="none" onChangeText={setSymbol} placeholder={h.assetType === "crypto" ? "e.g. bitcoin" : "e.g. 1155.KLSE"} />
                </>
              )}
              <Button text="Use automatic price" outline onPress={switchToAuto} disabled={busy} style={{ marginTop: 10 }} />
            </Card>
          )}
        </>
      )}

      <SectionTitle>Linked transactions</SectionTitle>
      {history.length === 0 ? (
        <Muted>No buy or sell transactions linked to an account.</Muted>
      ) : (
        history.map((t) => (
          <Card key={t.key} onPress={() => navigation.navigate("MoneyDetail", t)}>
            <View style={ui.spaceBetween}>
              <Text>{t.title}</Text>
              <Text fontWeight="bold" style={{ color: t.type === "investSell" ? c.income : c.expense }}>
                {t.type === "investSell" ? "+" : "-"} {formatSen(t.amountSen)}
              </Text>
            </View>
            <Muted>
              {shortDate(t.date)} · {money.accountName(t.accountId)} · {t.units} {unit}(s)
            </Muted>
          </Card>
        ))
      )}

      <Button text="Delete holding" status="danger" outline onPress={remove} style={{ marginTop: 20 }} />
    </MoneyScreen>
  );
}
