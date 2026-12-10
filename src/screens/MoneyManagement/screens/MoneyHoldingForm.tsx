// Add an investment holding
// With an account selected: also create an investBuy transaction and debit the account (same batched write)
// Price sources: Bursa (EODHD), crypto (CoinGecko), gold (API Ninjas) automatic; unit trusts manual; ASB fixed at RM1
import React, { useState } from "react";
import { View } from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { MoneyParamList } from "../types/moneyNavigation";
import { useMoney } from "../data/MoneyProvider";
import { TextInput, Button, Card, ChipGroup, InfoRow, Label, MoneyScreen, Muted } from "../components/MoneyUI";
import {
  AssetType,
  assetTypeOptions,
  errorText,
  formatSen,
  isValidDateStr,
  parseSen,
} from "../data/moneyShared";
import { addHolding } from "../data/moneyData";
import { API_NINJAS_KEY, EODHD_API_KEY } from "../data/moneyApiKeys";

const NO_ACCOUNT = "__none__";

// Whether this asset type supports automatic prices
export function autoPriceAvailable(t: AssetType): boolean {
  if (t === "crypto") return true;
  if (t === "stock") return !!EODHD_API_KEY;
  if (t === "gold") return !!API_NINJAS_KEY;
  return false;
}

export default function MoneyHoldingForm ({
  navigation,
}: NativeStackScreenProps<MoneyParamList, "MoneyHoldingForm">) {
  const money = useMoney();
  const [assetType, setAssetType] = useState<AssetType>("stock");
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [quantity, setQuantity] = useState("");
  const [price, setPrice] = useState("");
  const [fee, setFee] = useState("0.00");
  const [currentPrice, setCurrentPrice] = useState("");
  const [date, setDate] = useState(money.today);
  const [accountId, setAccountId] = useState<string>(NO_ACCOUNT);
  const [saving, setSaving] = useState(false);

  const isAsb = assetType === "asb";
  const auto = autoPriceAvailable(assetType);
  const qty = Number(quantity);
  const priceRM = isAsb ? 1 : Number(price);
  const feeSen = parseSen(fee || "0");
  const costSen =
    Number.isFinite(qty) && Number.isFinite(priceRM) && feeSen !== null
      ? Math.round(qty * priceRM * 100) + feeSen
      : null;

  const symbolHint: Record<AssetType, string> = {
    stock: "Bursa code, e.g. 1155.KLSE (Maybank)",
    crypto: "CoinGecko id, e.g. bitcoin, ethereum",
    gold: "Quantity is in grams",
    unitTrust: "Optional fund code",
    asb: "",
  };

  const save = async () => {
    if (!name.trim()) return alert("Please enter a name.");
    if (!(qty > 0)) return alert("Quantity must be more than 0.");
    if (!(priceRM > 0)) return alert("Please enter the purchase price per unit.");
    if (feeSen === null || feeSen < 0) return alert("Please enter a valid fee.");
    if (!isValidDateStr(date) || date > money.today) return alert("Please enter a valid date (not in the future).");
    if ((assetType === "stock" || assetType === "crypto") && auto && !symbol.trim()) {
      return alert("Please enter the symbol so the price can be updated automatically.");
    }
    const current = isAsb ? 1 : currentPrice.trim() ? Number(currentPrice) : priceRM;
    if (!(current > 0)) return alert("Please enter a valid current price.");

    if (accountId !== NO_ACCOUNT && costSen !== null) {
      const acc = money.accounts.find((a) => a.key === accountId);
      if (acc && costSen > acc.balanceSen) {
        return alert(`${acc.name} only has ${formatSen(acc.balanceSen)}.`);
      }
    }
    if (!money.user) return;

    // Gold needs no symbol (one shared gold price); stocks / crypto need one for auto-updates
    const priceSource = isAsb
      ? ("fixed" as const)
      : auto && (assetType === "gold" || symbol.trim())
        ? ("api" as const)
        : ("manual" as const);

    setSaving(true);
    try {
      await addHolding(
        money.uid,
        money.user,
        {
          name: name.trim(),
          assetType,
          symbol: symbol.trim(),
          currentPrice: current,
          priceSource,
        },
        {
          quantity: qty,
          priceRM,
          feeSen,
          date,
          accountId: accountId === NO_ACCOUNT ? null : accountId,
        },
      );
      // Fetch a price right away for new API holdings
      money.refreshHoldingPrices(false);
      navigation.goBack();
    } catch (error) {
      alert(`Could not save: ${errorText(error)}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <MoneyScreen title="Add holding" onBack={() => navigation.goBack()}>
      <Label>Asset type</Label>
      <ChipGroup
        options={assetTypeOptions as { label: string; value: AssetType }[]}
        value={assetType}
        onChange={(t) => {
          setAssetType(t);
          if (t === "asb" && !name.trim()) setName("ASB");
          if (t === "gold" && !name.trim()) setName("Gold");
        }}
      />

      <Label>Name</Label>
      <TextInput placeholder="e.g. Maybank shares, Public Ittikal" value={name} onChangeText={setName} />

      {!isAsb && (
        <>
          {/* All gold uses one gold price, so no symbol is needed */}
          {assetType !== "gold" && (
            <>
              <Label>Symbol</Label>
              <TextInput
                placeholder={symbolHint[assetType]}
                value={symbol}
                autoCapitalize="none"
                onChangeText={setSymbol}
              />
            </>
          )}
          <Muted style={{ marginTop: 6 }}>
            {assetType === "unitTrust"
              ? "Unit trusts have no free price source, so you update the price yourself."
              : auto
                ? assetType === "gold"
                  ? "The gold price (RM per gram) is updated automatically from the latest daily close."
                  : "The price will be updated automatically."
                : "No API key set for this source, so the price is entered by hand."}
          </Muted>
        </>
      )}

      <Label>{assetType === "gold" ? "Grams" : "Units"}</Label>
      <TextInput placeholder="e.g. 100" value={quantity} keyboardType="decimal-pad" onChangeText={setQuantity} />

      {isAsb ? (
        <Muted style={{ marginTop: 8 }}>ASB price is fixed at RM1.00 per unit.</Muted>
      ) : (
        <>
          <Label>Purchase price per {assetType === "gold" ? "gram" : "unit"} (RM)</Label>
          <TextInput placeholder="e.g. 1.20" value={price} keyboardType="decimal-pad" onChangeText={setPrice} />
        </>
      )}

      <Label>Fees (RM)</Label>
      <TextInput value={fee} keyboardType="decimal-pad" onChangeText={setFee} />

      {!isAsb && (
        <>
          <Label>Current price (optional)</Label>
          <TextInput
            placeholder="Same as purchase price"
            value={currentPrice}
            keyboardType="decimal-pad"
            onChangeText={setCurrentPrice}
          />
        </>
      )}

      <Label>Purchase date</Label>
      <TextInput placeholder="YYYY-MM-DD" value={date} onChangeText={setDate} />

      <Label>Paid from account</Label>
      <ChipGroup
        options={[
          { label: "Don't link (already owned)", value: NO_ACCOUNT },
          ...money.accounts.map((a) => ({ label: a.name, value: a.key })),
        ]}
        value={accountId}
        onChange={setAccountId}
      />
      <Muted style={{ marginTop: 6 }}>
        Linking creates an &ldquo;Invest (buy)&rdquo; transaction and reduces the account balance, so it
        appears in your monthly spent / saved / invested breakdown.
      </Muted>

      {costSen !== null && qty > 0 && priceRM > 0 && (
        <Card style={{ marginTop: 15 }}>
          <InfoRow label="Total cost" value={formatSen(costSen)} bold />
          <InfoRow label="Average cost / unit" value={`RM ${(costSen / 100 / qty).toFixed(4)}`} />
        </Card>
      )}

      <View style={{ marginTop: 10 }}>
        <Button text={saving ? "Saving..." : "Save"} onPress={save} disabled={saving} />
      </View>
    </MoneyScreen>
  );
}
