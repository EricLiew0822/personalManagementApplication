// Add a transaction: Expense / Income / Transfer
// Saved with a batched write: transaction doc + account balance (increment) succeed or fail together
// AI: scan a receipt so Gemini reads merchant, amount, date and category (pre-fill only; saved on Add);
//     "Suggest" proposes a category from the title / note (keywords first, AI as fallback)
import React, { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Platform, Switch, View } from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Text } from "react-native-rapi-ui";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { MoneyParamList } from "../types/moneyNavigation";
import { useMoney } from "../hooks/MoneyProvider";
import {
  TextInput,
  Button,
  Picker,
  Banner,
  ChipGroup,
  EmptyState,
  Label,
  MoneyScreen,
  Muted,
  styles as ui,
  useMoneyColors,
} from "../components/MoneyUI";
import {
  addDays,
  askConfirm,
  errorText,
  expenseCategories,
  formatSen,
  incomeCategories,
  isValidDateStr,
  parseSen,
  senToInput,
} from "../hooks/moneyShared";
import { addTransaction, saveSettings } from "../hooks/moneyData";
import {
  aiRequestsLeft,
  prepareReceiptImage,
  scanReceipt,
  suggestCategory,
} from "../engines/ai";
import { shouldSuggestOneOff } from "../engines/spending";

type FormType = "expense" | "income" | "transfer";

// Native: ask camera or library; web: open the library directly
function chooseImageSource(): Promise<"camera" | "library" | null> {
  if (Platform.OS === "web") return Promise.resolve("library");
  return new Promise((resolve) => {
    Alert.alert(
      "Scan receipt",
      "Take a photo of the receipt or choose one from your gallery.",
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(null) },
        { text: "Gallery", onPress: () => resolve("library") },
        { text: "Camera", onPress: () => resolve("camera") },
      ],
      { cancelable: true, onDismiss: () => resolve(null) },
    );
  });
}

export default function MoneyAdd({
  navigation,
  route,
}: NativeStackScreenProps<MoneyParamList, "MoneyAdd">) {
  const money = useMoney();
  const c = useMoneyColors();
  const today = money.today;

  const [type, setType] = useState<FormType>(route.params?.type ?? "expense");
  const [accountId, setAccountId] = useState<string>(money.accounts[0]?.key ?? "");
  const [toAccountId, setToAccountId] = useState<string>(money.accounts[1]?.key ?? "");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [category, setCategory] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [entryMethod, setEntryMethod] = useState<"manual" | "receipt">("manual");
  // one-off: auto-enabled for large amounts (stops once the user toggles it)
  const [oneOff, setOneOff] = useState(false);
  const [oneOffTouched, setOneOffTouched] = useState(false);
  const oneOffSuggested = type === "expense" && shouldSuggestOneOff(parseSen(amount), money.spending.adsSen);
  useEffect(() => {
    if (!oneOffTouched) setOneOff(oneOffSuggested);
  }, [oneOffSuggested, oneOffTouched]);
  const [scanNotice, setScanNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "saving" | "scanning" | "suggesting">(null);

  // Opened while data is loading: pick the default account once accounts arrive
  useEffect(() => {
    if (!accountId && money.accounts[0]) setAccountId(money.accounts[0].key);
    if (!toAccountId && money.accounts[1]) setToAccountId(money.accounts[1].key);
  }, [money.accounts]);

  const categories = type === "income" ? incomeCategories : expenseCategories;
  const accountOptions = money.accounts.map((a) => ({ label: a.name, value: a.key }));

  const changeType = (t: FormType) => {
    setType(t);
    setCategory(null); // the old category may not belong to the new type
  };

  const resetForm = () => {
    setTitle("");
    setAmount("");
    setCategory(null);
    setNote("");
    setDate(today);
    setEntryMethod("manual");
    setOneOff(false);
    setOneOffTouched(false);
    setScanNotice(null);
  };

  // ================= AI receipt scan =================
  const scan = async () => {
    if (!money.settings.aiConsent) {
      const ok = await askConfirm(
        "Scan receipts with AI",
        "The receipt photo will be sent to Google Gemini (Firebase AI Logic) to read the merchant, total, date and category. On the free tier, Google may use submitted content to improve its products. The photo is not saved by this app. Continue?",
        "I agree",
      );
      if (!ok) return;
      saveSettings(money.uid, { aiConsent: true }).catch(() => {});
    }
    if (aiRequestsLeft(money.settings) <= 0) {
      alert("You have used today's 20 AI requests. Please enter the receipt manually.");
      return;
    }

    const source = await chooseImageSource();
    if (!source) return;

    try {
      let result: ImagePicker.ImagePickerResult;
      if (source === "camera") {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return alert("Camera permission is needed to scan receipts.");
        result = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.8 });
      } else {
        result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images"],
          quality: 0.8,
        });
      }
      if (result.canceled || !result.assets?.[0]?.uri) return;

      setBusy("scanning");
      const base64 = await prepareReceiptImage(result.assets[0].uri);
      const scanResult = await scanReceipt(money.uid, money.settings, base64);
      if (!scanResult.ok) {
        alert(scanResult.reason);
        return;
      }
      const d = scanResult.draft;
      setType("expense");
      setTitle(d.merchant);
      setAmount(senToInput(d.amountSen));
      setDate(d.date);
      setCategory(d.category);
      setEntryMethod("receipt");
      const notes: string[] = [];
      if (d.dateAdjusted) notes.push("the date could not be read, so today is used");
      if (d.categoryAdjusted) notes.push("the category was set to Others");
      setScanNotice(
        `Receipt read: ${formatSen(d.amountSen)} at ${d.merchant}. Please check the details before saving` +
          (notes.length ? ` (${notes.join("; ")}).` : "."),
      );
    } catch (error) {
      alert(`Could not read receipt: ${errorText(error)}`);
    } finally {
      setBusy(null);
    }
  };

  // ================= Category suggestion =================
  const suggest = async () => {
    const text = `${title} ${note}`.trim();
    if (!text) return alert("Type a title or note first, e.g. \"nasi lemak\".");
    setBusy("suggesting");
    try {
      const result = await suggestCategory(money.uid, money.settings, text);
      if (!result) {
        alert("No suggestion found. Please choose a category.");
        return;
      }
      setCategory(result.category);
    } finally {
      setBusy(null);
    }
  };

  // ================= Save =================
  const save = async () => {
    const amountSen = parseSen(amount);
    const trimmedTitle = title.trim() || (type === "transfer" ? "Transfer" : "");
    if (!trimmedTitle) return alert("Title is required.");
    if (amountSen === null || amountSen <= 0) {
      return alert("Please enter a valid amount (more than 0).");
    }
    if (!isValidDateStr(date)) return alert("Please enter the date as YYYY-MM-DD.");
    if (date > today) return alert("The date cannot be in the future.");
    if (!accountId) return alert("Please choose an account.");

    if (type === "transfer") {
      if (!toAccountId || toAccountId === accountId) {
        return alert("Please choose two different accounts.");
      }
      // increment() doesn't check balances, so validate transfers here
      const from = money.accounts.find((a) => a.key === accountId);
      if (from && amountSen > from.balanceSen) {
        return alert(`${from.name} only has ${formatSen(from.balanceSen)}.`);
      }
    } else if (!category) {
      return alert("Please choose a category.");
    }

    if (!money.user) return alert("You must be logged in to add a transaction.");

    setBusy("saving");
    try {
      const { status } = await addTransaction(money.uid, money.user, {
        type,
        title: trimmedTitle,
        amountSen,
        category: type === "transfer" ? "Transfer" : category!,
        note: note.trim(),
        date,
        accountId,
        toAccountId: type === "transfer" ? toAccountId : null,
        entryMethod,
        oneOff: type === "expense" && oneOff,
      });
      resetForm();
      alert(
        status === "queued"
          ? "Saved on this phone. It will sync when you are back online."
          : "Transaction added.",
      );
    } catch (error) {
      // Keep the form on failure so the user can retry
      alert(`Error adding transaction: ${errorText(error)}`);
    } finally {
      setBusy(null);
    }
  };

  if (money.ready && money.accounts.length === 0) {
    return (
      <MoneyScreen title="Add transaction" onBack={() => navigation.goBack()}>
        <EmptyState
          icon="wallet-outline"
          title="Add an account first"
          message="Every transaction belongs to an account (cash, bank or e-wallet)."
          action={
            <Button text="Add account" onPress={() => navigation.navigate("MoneyAccountForm")} />
          }
        />
      </MoneyScreen>
    );
  }

  return (
    <MoneyScreen title="Add transaction" onBack={() => navigation.goBack()}>
      {type !== "transfer" && (
        <Button
          text={busy === "scanning" ? "Reading receipt..." : "Scan receipt with AI"}
          outline
          leftContent={
            busy === "scanning" ? (
              <ActivityIndicator size="small" color={c.primary} />
            ) : (
              <Ionicons name="camera-outline" size={18} color={c.primary} />
            )
          }
          onPress={scan}
          disabled={busy !== null}
        />
      )}
      {scanNotice && (
        <View style={{ marginTop: 12 }}>
          <Banner icon="sparkles-outline" color={c.primary} title="Check the scanned details">
            <Text size="sm" style={{ marginTop: 4 }}>
              {scanNotice}
            </Text>
          </Banner>
        </View>
      )}

      <Label>Type</Label>
      <ChipGroup
        options={[
          { label: "Expense", value: "expense" as FormType },
          { label: "Income", value: "income" as FormType },
          { label: "Transfer", value: "transfer" as FormType },
        ]}
        value={type}
        onChange={changeType}
        disabled={busy !== null}
      />

      <Label>{type === "transfer" ? "From account" : "Account"}</Label>
      <ChipGroup options={accountOptions} value={accountId} onChange={setAccountId} />

      {type === "transfer" && (
        <>
          <Label>To account</Label>
          <ChipGroup options={accountOptions} value={toAccountId} onChange={setToAccountId} />
        </>
      )}

      <Label>Title</Label>
      <TextInput
        placeholder={type === "transfer" ? "Transfer" : "e.g. Lunch, Grab ride, Salary"}
        value={title}
        autoCapitalize="sentences"
        onChangeText={setTitle}
      />

      <Label>Amount (RM)</Label>
      <TextInput placeholder="0.00" value={amount} keyboardType="decimal-pad" onChangeText={setAmount} />

      {type === "expense" && (
        <View style={[ui.spaceBetween, { marginTop: 12 }]}>
          <View style={{ flex: 1 }}>
            <Text>One-off purchase</Text>
            <Muted>
              {oneOffSuggested
                ? "This is much bigger than your usual daily spending, so it is not counted in your daily average. Turn off if you spend like this often."
                : "Turn on for a rare big purchase (e.g. a laptop) so it does not make your forecast too pessimistic."}
            </Muted>
          </View>
          <Switch
            value={oneOff}
            onValueChange={(v) => {
              setOneOff(v);
              setOneOffTouched(true);
            }}
          />
        </View>
      )}

      <Label>Date</Label>
      <TextInput placeholder="YYYY-MM-DD" value={date} onChangeText={setDate} />
      <View style={[ui.row, { marginTop: 8 }]}>
        <ChipGroup
          options={[
            { label: "Today", value: today },
            { label: "Yesterday", value: addDays(today, -1) },
          ]}
          value={date}
          onChange={setDate}
        />
      </View>

      {type !== "transfer" && (
        <>
          <View style={[ui.spaceBetween, { marginTop: 15, marginBottom: 8 }]}>
            <Text>Category</Text>
            {type === "expense" && (
              <Button
                size="sm"
                text={busy === "suggesting" ? "Thinking..." : "Suggest"}
                outline
                leftContent={<Ionicons name="sparkles-outline" size={14} color={c.primary} />}
                onPress={suggest}
                disabled={busy !== null}
              />
            )}
          </View>
          <Picker
            // rapi-ui Picker reads value only on first render; key forces a rebuild when it changes
            key={`category-${category ?? "none"}-${categories.length}`}
            items={categories}
            value={category}
            placeholder="Choose a category"
            onValueChange={(val) => setCategory(val)}
          />
        </>
      )}

      <Label>Note (optional)</Label>
      <TextInput
        placeholder="Any extra details"
        value={note}
        multiline
        numberOfLines={3}
        onChangeText={setNote}
      />

      <Muted style={{ marginTop: 10 }}>
        Paying a recurring bill? Use "Mark as paid" in Recurring instead, so it is not counted
        twice in your forecast.
      </Muted>

      <Button
        text={busy === "saving" ? "Saving..." : "Add"}
        onPress={save}
        style={{ marginTop: 20 }}
        disabled={busy !== null}
      />
    </MoneyScreen>
  );
}
