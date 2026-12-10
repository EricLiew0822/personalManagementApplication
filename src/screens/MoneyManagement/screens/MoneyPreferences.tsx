// Money settings: safety level, daily spending estimate, AI consent, today's AI usage
import React, { useState } from "react";
import { Platform, Switch, View } from "react-native";
import * as Device from "expo-device";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Text } from "react-native-rapi-ui";
import { MoneyParamList } from "../types/moneyNavigation";
import { useMoney } from "../data/MoneyProvider";
import { TextInput, Button, Card, InfoRow, Label, MoneyScreen, Muted, SectionTitle, styles as ui } from "../components/MoneyUI";
import { errorText, formatSen, parseSen, senToInput } from "../data/moneyShared";
import { saveSettings } from "../data/moneyData";
import { AI_DAILY_LIMIT, aiRequestsLeft } from "../engines/ai";
import { runBenchmark } from "../engines/benchmark";
import { API_NINJAS_KEY, COINGECKO_DEMO_KEY, EODHD_API_KEY } from "../data/moneyApiKeys";
import { getPrimaryGeminiModel } from "../../../config/gemini";

export default function MoneyPreferences ({
  navigation,
}: NativeStackScreenProps<MoneyParamList, "MoneyPreferences">) {
  const money = useMoney();
  const s = money.settings;
  const [safety, setSafety] = useState(senToInput(s.safetyLevelSen));
  const [estimate, setEstimate] = useState(senToInput(s.dailyEstimateSen));
  const [saving, setSaving] = useState(false);
  const [bench, setBench] = useState<ReturnType<typeof runBenchmark> | null>(null);
  const [benchRunning, setBenchRunning] = useState(false);

  // Benchmark (Assignment 2, section 4.2): run on an Android phone and record the results
  const runPerformanceTest = () => {
    setBenchRunning(true);
    // Show "Running..." before starting the work
    setTimeout(() => {
      try {
        setBench(runBenchmark(30));
      } finally {
        setBenchRunning(false);
      }
    }, 50);
  };

  // Sync the inputs when settings load / change in Firestore (adjusted during render, not in an effect)
  const [syncedFrom, setSyncedFrom] = useState({ safety: s.safetyLevelSen, estimate: s.dailyEstimateSen });
  if (syncedFrom.safety !== s.safetyLevelSen || syncedFrom.estimate !== s.dailyEstimateSen) {
    setSyncedFrom({ safety: s.safetyLevelSen, estimate: s.dailyEstimateSen });
    setSafety(senToInput(s.safetyLevelSen));
    setEstimate(senToInput(s.dailyEstimateSen));
  }

  const save = async () => {
    const safetyLevelSen = parseSen(safety);
    const dailyEstimateSen = parseSen(estimate);
    if (safetyLevelSen === null || safetyLevelSen < 0) return alert("Please enter a valid safety level.");
    if (dailyEstimateSen === null || dailyEstimateSen < 0) return alert("Please enter a valid daily estimate.");
    setSaving(true);
    try {
      await saveSettings(money.uid, { safetyLevelSen, dailyEstimateSen });
      alert("Settings saved.");
    } catch (error) {
      alert(`Could not save: ${errorText(error)}`);
    } finally {
      setSaving(false);
    }
  };

  const sp = money.spending;

  return (
    <MoneyScreen title="Money settings" onBack={() => navigation.goBack()}>
      <SectionTitle>Forecast</SectionTitle>
      <Label>Safety level (RM)</Label>
      <TextInput value={safety} keyboardType="decimal-pad" onChangeText={setSafety} />
      <Muted style={{ marginTop: 6 }}>
        You get a warning when your balance is expected to fall below this amount.
      </Muted>

      <Label>Your usual daily spending (RM)</Label>
      <TextInput value={estimate} keyboardType="decimal-pad" onChangeText={setEstimate} />
      <Muted style={{ marginTop: 6 }}>
        Used for new users. During your first 14 days it is blended with your real spending;
        after that only your real spending is used.
      </Muted>

      <Button text={saving ? "Saving..." : "Save"} onPress={save} disabled={saving} style={{ marginTop: 20 }} />

      <Card style={{ marginTop: 15 }}>
        <Text fontWeight="bold">Average daily spending (ADS)</Text>
        <InfoRow label="ADS used in forecast" value={formatSen(sp.adsSen)} bold />
        <InfoRow label="Days of history (D)" value={`${sp.historyDays} of 30`} />
        <InfoRow
          label="Method"
          value={
            sp.method === "estimate"
              ? "Your estimate (no history yet)"
              : sp.method === "blended"
                ? `Blended, ${Math.round(sp.weight * 100)}% real data`
                : "Real spending, last 30 days"
          }
        />
        <InfoRow label="Variable spending (V)" value={formatSen(sp.variableTotalSen)} />
        {sp.oneOffExcludedSen > 0 && (
          <InfoRow label="One-off purchases left out" value={formatSen(sp.oneOffExcludedSen)} />
        )}
        <Muted style={{ marginTop: 6 }}>
          Recurring bills, transfers, investments and one-off purchases are not included, so they
          do not make the forecast wrong.
        </Muted>
      </Card>

      <SectionTitle>AI assistant</SectionTitle>
      <Card>
        <View style={ui.spaceBetween}>
          <View style={{ flex: 1 }}>
            <Text>Allow receipt scanning with AI</Text>
            <Muted>
              Receipt photos are sent to Google Gemini only when you scan one. Advice requests
              send numbers and dates only, never names or notes.
            </Muted>
          </View>
          <Switch
            value={s.aiConsent}
            onValueChange={(v) => saveSettings(money.uid, { aiConsent: v }).catch(() => {})}
          />
        </View>
        <InfoRow
          label="AI requests left today"
          value={`${aiRequestsLeft(s)} of ${AI_DAILY_LIMIT}`}
        />
        <InfoRow label="Model" value={getPrimaryGeminiModel()} />
      </Card>

      <SectionTitle>Price sources</SectionTitle>
      <Card>
        <InfoRow label="Bursa shares (EODHD)" value={EODHD_API_KEY ? "Key set" : "No key – manual price"} />
        {Platform.OS === "web" && EODHD_API_KEY ? (
          <Muted style={{ marginTop: 4 }}>
            Bursa prices update on the phone app only: web browsers block EODHD requests (CORS), so
            the web version keeps the last saved price.
          </Muted>
        ) : null}
        <InfoRow label="Gold (API Ninjas)" value={API_NINJAS_KEY ? "Key set" : "No key – manual price"} />
        <InfoRow label="Crypto (CoinGecko)" value={COINGECKO_DEMO_KEY ? "Demo key set" : "Public endpoint"} />
        <InfoRow label="USD → MYR (Frankfurter)" value="No key needed" />
        <Muted style={{ marginTop: 6 }}>Keys are set in .env (CoinGecko demo key: moneyApiKeys.ts).</Muted>
      </Card>

      <SectionTitle>Performance test</SectionTitle>
      <Card>
        <Muted>
          Times the forecast and the debt simulation with 1,000 transactions, 20 recurring items and
          5 debts in memory, 30 runs each. Only the calculation is timed (no Firestore or screen
          drawing). Nothing is saved.
        </Muted>
        <Button
          text={benchRunning ? "Running..." : "Run performance test"}
          outline
          onPress={runPerformanceTest}
          disabled={benchRunning}
          style={{ marginTop: 10 }}
        />
        {bench && (
          <View style={{ marginTop: 10 }}>
            <InfoRow
              label="Device"
              value={`${Device.manufacturer ?? ""} ${Device.modelName ?? Platform.OS}`.trim()}
            />
            <InfoRow label="OS" value={`${Device.osName ?? Platform.OS} ${Device.osVersion ?? ""}`.trim()} />
            <InfoRow
              label="Forecast – median / max"
              value={`${bench.forecast.median.toFixed(2)} / ${bench.forecast.max.toFixed(2)} ms`}
              bold
            />
            <InfoRow
              label="Debt simulation – median / max"
              value={`${bench.debt.median.toFixed(2)} / ${bench.debt.max.toFixed(2)} ms`}
              bold
            />
            <InfoRow label="Runs" value={String(bench.forecast.runs)} />
            <Muted style={{ marginTop: 6 }}>Target: median under 200 ms.</Muted>
          </View>
        )}
      </Card>
    </MoneyScreen>
  );
}
