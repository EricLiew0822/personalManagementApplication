import React, { useEffect, useState } from "react";
import {
  View,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  TouchableOpacity,
} from "react-native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  Layout,
  TopNav,
  Text,
} from "react-native-rapi-ui";
import { Ionicons } from "@expo/vector-icons";
import {
  onSnapshot,
  updateDoc,
  arrayUnion,
  runTransaction,
} from "firebase/firestore";
import { MoneyParamList } from "../types/moneyNavigation";
import {
  MoneyTransaction,
  MoneyComment,
  toMoneyTransaction,
  formatSen,
  confirmAction,
  longDate,
  transactionTypeLabel,
} from "../data/moneyShared";
import { db } from "../data/moneyHost";
import { moneyDoc } from "../data/moneyData";
import { useMoney } from "../data/MoneyProvider";
import { Badge, Button, TextInput, useMoneyColors } from "../components/MoneyUI";

const MAX_COMMENT_LENGTH = 300;

export default function MoneyDetail({
  navigation,
  route,
}: NativeStackScreenProps<MoneyParamList, "MoneyDetail">) {
  const c = useMoneyColors();
  const money = useMoney();
  const currentUser = money.user;
  const uid = money.uid;

  // Show the data passed from MoneyList first (route params),
  // then listen to the record live so edits made on the Edit screen appear here
  const [transaction, setTransaction] = useState<MoneyTransaction>(
    route.params,
  );
  const [commentText, setCommentText] = useState<string>("");
  const [sending, setSending] = useState<boolean>(false);

  const transactionId = route.params.key;

  useEffect(() => {
    if (!uid) return; // signed out
    const unsubscribe = onSnapshot(
      moneyDoc(uid, "transactions", transactionId),
      (snapshot) => {
        if (!snapshot.exists()) {
          // deleted elsewhere
          alert("This transaction no longer exists.");
          navigation.goBack();
          return;
        }
        setTransaction(toMoneyTransaction(snapshot.id, snapshot.data()));
      },
      (error) => console.error("Error loading transaction:", error),
    );
    return unsubscribe;
  }, [uid, transactionId, navigation]);

  // Comments live in this record's Comments array;
  // the onSnapshot above already watches this doc, so comments update live
  const comments = transaction.Comments;

  const addComment = async () => {
    const text = commentText.trim();

    if (!text) {
      alert("Please write a comment first.");
      return;
    }
    if (!currentUser) {
      alert("You must be logged in to comment.");
      return;
    }

    setSending(true);
    try {
      // arrayUnion appends to Comments (creating the field if missing)
      const newComment: MoneyComment = {
        userId: currentUser.uid,
        userName: currentUser.displayName ?? "",
        comment: text,
        createdAt: Date.now(),
      };
      await updateDoc(moneyDoc(uid, "transactions", transactionId), {
        Comments: arrayUnion(newComment),
      });

      setCommentText("");
    } catch (error) {
      console.error("Error adding comment:", error);
      alert(
        error instanceof Error ? error.message : "Couldn't add comment.",
      );
    } finally {
      setSending(false);
    }
  };

  // Remove one comment from the Comments array:
  // read the latest array, drop the entry with the same author and time, write it back.
  // runTransaction prevents overwriting comments added concurrently
  const deleteComment = (target: MoneyComment) => {
    confirmAction("Delete comment?", target.comment, async () => {
      try {
        const ref = moneyDoc(uid, "transactions", transactionId);
        await runTransaction(db, async (tx) => {
          const snapshot = await tx.get(ref);
          const current: any[] = snapshot.data()?.Comments ?? [];
          const index = current.findIndex(
            (item) =>
              item?.userId === target.userId &&
              Number(item?.createdAt) === target.createdAt,
          );
          if (index === -1) return; // already deleted
          tx.update(ref, {
            Comments: current.filter((_, i) => i !== index),
          });
        });
      } catch (error) {
        console.error("Error deleting comment:", error);
        alert(
          error instanceof Error ? error.message : "Couldn't delete comment.",
        );
      }
    });
  };

  const isIncome = transaction.type === "income" || transaction.type === "investSell";
  const isTransfer = transaction.type === "transfer";
  const amountColor = isTransfer ? c.primary : isIncome ? c.income : c.expense;
  const iconColor = c.text;

  const cardStyle = {
    backgroundColor: c.card,
    borderColor: c.border,
  };

  const debtLines = transaction.debtAllocation
    ? Object.entries(transaction.debtAllocation)
        .map(([id, paid]) => {
          const name = money.debts.find((d) => d.key === id)?.name ?? "Debt";
          return `${name}: ${formatSen(paid)}`;
        })
        .join("\n")
    : null;

  const infoRows = [
    { label: "Date", value: transaction.date ? longDate(transaction.date) : "-" },
    {
      label: isTransfer ? "From → To" : "Account",
      value: isTransfer
        ? `${money.accountName(transaction.accountId)} → ${money.accountName(transaction.toAccountId)}`
        : money.accountName(transaction.accountId),
    },
    { label: "Category", value: transaction.category || "-" },
    ...(transaction.isRecurring
      ? [{ label: "Source", value: "Recurring item (not counted in average daily spending)" }]
      : []),
    ...(transaction.entryMethod === "receipt"
      ? [{ label: "Entry", value: "Scanned receipt (AI)" }]
      : []),
    ...(transaction.oneOff
      ? [{ label: "One-off", value: "Not counted in average daily spending" }]
      : []),
    ...(debtLines ? [{ label: "Debt payments", value: debtLines }] : []),
    ...(transaction.units
      ? [
          { label: "Units", value: String(transaction.units) },
          ...(transaction.realisedPLSen != null
            ? [{ label: "Realized profit / loss", value: formatSen(transaction.realisedPLSen) }]
            : []),
        ]
      : []),
    { label: "Note", value: transaction.note || "-" },
    {
      label: "Created",
      value: transaction.startDate
        ? new Date(transaction.startDate).toLocaleString()
        : "-",
    },
    {
      label: "Last updated",
      value: transaction.updatedDate
        ? new Date(transaction.updatedDate).toLocaleString()
        : "-",
    },
  ];

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      enabled
      style={{ flex: 1 }}
    >
      <Layout backgroundColor={c.page}>
        <TopNav
          backgroundColor={c.page}
          borderColor={c.border}
          middleTextStyle={{ color: c.text }}
          middleContent="Transaction detail"
          leftContent={
            <Ionicons name="chevron-back" size={20} color={iconColor} />
          }
          leftAction={() => navigation.goBack()}
        />

        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          {/* ================= Record details ================= */}
          <View style={[styles.card, cardStyle]}>
            <View style={styles.headerRow}>
              <Badge text={transactionTypeLabel[transaction.type]} color={amountColor} />
            </View>
            <Text fontWeight="bold" size="h3" style={styles.title}>
              {transaction.title}
            </Text>
            <Text fontWeight="bold" size="h2" style={{ color: amountColor }}>
              {isTransfer ? "" : isIncome ? "+" : "-"} {formatSen(transaction.amountSen)}
            </Text>

            {infoRows.map((row) => (
              <View key={row.label} style={styles.infoRow}>
                <Text size="sm" style={styles.infoLabel}>
                  {row.label}
                </Text>
                <Text style={styles.infoValue}>{row.value}</Text>
              </View>
            ))}

            <Button
              text="Edit transaction"
              outline
              leftContent={
                <Ionicons
                  name="create-outline"
                  size={18}
                  color={c.primary}
                />
              }
              onPress={() => navigation.navigate("MoneyEdit", transaction)}
              style={{ marginTop: 15 }}
            />
          </View>

          {/* ================= Comments ================= */}
          <Text fontWeight="bold" size="lg" style={styles.sectionTitle}>
            Comments ({comments.length})
          </Text>

          {comments.length === 0 ? (
            <Text style={styles.emptyText}>
              No comments yet. Be the first to comment!
            </Text>
          ) : (
            comments.map((comment) => {
              const isMine = comment.userId === currentUser?.uid;
              return (
                <View
                  key={`${comment.userId}-${comment.createdAt}`}
                  style={[styles.comment, cardStyle]}
                >
                  <View style={styles.commentHeader}>
                    <Text fontWeight="bold" size="sm" style={{ flex: 1 }}>
                      {comment.userName || "Unknown user"}
                    </Text>
                    {/* Users can only delete their own comments */}
                    {isMine && (
                      <TouchableOpacity
                        onPress={() => deleteComment(comment)}
                        hitSlop={10}
                      >
                        <Ionicons
                          name="trash-outline"
                          size={18}
                          color={c.expense}
                        />
                      </TouchableOpacity>
                    )}
                  </View>
                  <Text style={styles.commentText}>{comment.comment}</Text>
                  <Text size="sm" style={styles.commentDate}>
                    {new Date(comment.createdAt).toLocaleString()}
                  </Text>
                </View>
              );
            })
          )}

          {/* ================= New comment ================= */}
          <TextInput
            containerStyle={{ marginTop: 15 }}
            placeholder="Write a comment..."
            value={commentText}
            multiline
            maxLength={MAX_COMMENT_LENGTH}
            onChangeText={setCommentText}
          />
          <Text size="sm" style={styles.counter}>
            {commentText.length}/{MAX_COMMENT_LENGTH}
          </Text>
          <Button
            text={sending ? "Sending..." : "Add comment"}
            leftContent={
              <Ionicons name="chatbubble-outline" size={18} color="#FFF" />
            }
            onPress={addComment}
            disabled={sending}
          />
        </ScrollView>
      </Layout>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 15,
    paddingBottom: 40,
  },
  card: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 16,
  },
  headerRow: {
    flexDirection: "row",
  },
  title: {
    marginTop: 10,
  },
  infoRow: {
    marginTop: 12,
  },
  infoLabel: {
    opacity: 0.6,
  },
  infoValue: {
    marginTop: 2,
  },
  sectionTitle: {
    marginTop: 25,
    marginBottom: 10,
  },
  emptyText: {
    opacity: 0.6,
    textAlign: "center",
    marginVertical: 15,
  },
  comment: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },
  commentHeader: {
    flexDirection: "row",
    alignItems: "center",
  },
  commentText: {
    marginTop: 6,
    lineHeight: 20,
  },
  commentDate: {
    marginTop: 6,
    opacity: 0.6,
  },
  counter: {
    textAlign: "right",
    opacity: 0.6,
    marginTop: 4,
    marginBottom: 10,
  },
});
