// "Explain with AI" button and result, shared by the Forecast and Debt Planner screens.
// Every amount and date in the AI reply is checked first; on failure the rule template is shown with the reason.
import React, { useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { Text } from "react-native-rapi-ui";
import { Ionicons } from "@expo/vector-icons";
import { Button, Card, Muted, useMoneyColors } from "./MoneyUI";
import { AdviceResult, AI_LABEL } from "../engines/ai";

export default function AdviceBox({
  onExplain,
  buttonText = "Explain with AI",
}: {
  onExplain: () => Promise<AdviceResult>;
  buttonText?: string;
}) {
  const c = useMoneyColors();
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AdviceResult | null>(null);

  const run = async () => {
    setLoading(true);
    try {
      setResult(await onExplain());
    } finally {
      setLoading(false);
    }
  };

  return (
    <View>
      <Button
        text={loading ? "Thinking..." : buttonText}
        leftContent={
          loading ? (
            <ActivityIndicator size="small" color="#FFF" />
          ) : (
            <Ionicons name="sparkles-outline" size={18} color="#FFF" />
          )
        }
        onPress={run}
        disabled={loading}
      />
      {result && (
        <Card style={{ marginTop: 12 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 6 }}>
            <Ionicons
              name={result.source === "ai" ? "sparkles" : "calculator-outline"}
              size={16}
              color={result.source === "ai" ? c.primary : c.muted}
            />
            <Text size="sm" fontWeight="bold" style={{ color: result.source === "ai" ? c.primary : c.muted }}>
              {result.source === "ai" ? AI_LABEL : "Calculated advice"}
            </Text>
          </View>
          <Text style={{ lineHeight: 21 }}>{result.text}</Text>
          {result.reason && <Muted style={{ marginTop: 8 }}>Shown instead of AI: {result.reason}.</Muted>}
        </Card>
      )}
    </View>
  );
}
