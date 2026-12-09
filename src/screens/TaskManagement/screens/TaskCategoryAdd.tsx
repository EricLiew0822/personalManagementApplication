import React, { useState } from "react";
import {
  Platform,
  KeyboardAvoidingView,
  ScrollView,
  Alert,
  StyleSheet,
  View,
} from "react-native";
import { MainStackParamList } from "../../../types/navigation";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  Layout,
  TopNav,
  Text,
  useTheme,
  themeColor,
  TextInput,
  Button,
} from "react-native-rapi-ui";
import { Ionicons } from "@expo/vector-icons";
import {
  addDoc,
  collection,
  query,
  where,
  getDocs,
} from "firebase/firestore";
import { auth, db } from "../../../config/firebase";

function showMessage(title: string, message: string) {
  if (Platform.OS === "web") {
    alert(`${title}: ${message}`);
  } else {
    Alert.alert(title, message);
  }
}

export default function TaskCategoryAdd({
  navigation,
}: NativeStackScreenProps<MainStackParamList, "TaskCategoryAdd">) {
  const { isDarkmode } = useTheme();

  const [categoryName, setCategoryName] = useState<string>("");
  const [categoryDescription, setCategoryDescription] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);

  const pageBackground = isDarkmode ? "#17171E" : "#F5F6FA";

  const resetForm = () => {
    setCategoryName("");
    setCategoryDescription("");
  };

  const handleAddCategory = async () => {
    const trimmedCategoryName = categoryName.trim();
    const trimmedCategoryDescription = categoryDescription.trim();

    if (!trimmedCategoryName) {
      showMessage("Invalid input", "Category name is required.");
      return;
    }

    if (!trimmedCategoryDescription) {
      showMessage("Invalid input", "Category description is required.");
      return;
    }

    const currentUser = auth.currentUser;

    if (!currentUser) {
      showMessage("Login required", "You must be logged in to add a category.");
      return;
    }

    try {
      setLoading(true);


      const q = query(
        collection(db, "TaskCategory"),
        where("CreatedUser.CreatedUserId", "==", currentUser.uid)
      );
      const existingSnap = await getDocs(q);
      const isDuplicate = existingSnap.docs.some(
        (docSnap) =>
          (docSnap.data().categoryName ?? "").toLowerCase() ===
          trimmedCategoryName.toLowerCase()
      );

      if (isDuplicate) {
        showMessage(
          "Duplicate category",
          `Category "${trimmedCategoryName}" already exists.`
        );
        setLoading(false);
        return;
      }

      const now = Date.now();

      const docRef = await addDoc(collection(db, "TaskCategory"), {
        categoryName: trimmedCategoryName,
        categoryDescription: trimmedCategoryDescription,
        startDate: now,
        updatedDate: now,
        CreatedUser: {
          CreatedUserId: currentUser.uid,
          CreatedUserName: currentUser.displayName ?? "",
          CreatedUserPhoto: currentUser.photoURL ?? "",
        },
      });

      resetForm();

      showMessage("Success", `Category added successfully (ID: ${docRef.id}).`);
      navigation.goBack();
    } catch (error) {
      console.error("Error adding task category:", error);
      showMessage(
        "Save failed",
        error instanceof Error
          ? error.message
          : "Error adding category. Please try again."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      enabled
      style={{ flex: 1 }}
    >
      <Layout>
        <TopNav
          middleContent="Add task category"
          leftContent={
            <Ionicons
              name="chevron-back"
              size={20}
              color={isDarkmode ? themeColor.white100 : themeColor.dark}
            />
          }
          leftAction={() => navigation.goBack()}
        />

        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.page,
            { backgroundColor: pageBackground },
          ]}
        >
          <Text fontWeight="bold" style={styles.sectionTitle}>
            New Task Category
          </Text>

          <Text style={styles.label}>Category name</Text>
          <TextInput
            placeholder="Enter category name (e.g. Finance, Fitness)"
            value={categoryName}
            autoCapitalize="words"
            autoCorrect
            onChangeText={setCategoryName}
          />

          <Text style={styles.label}>Category description</Text>
          <TextInput
            placeholder="Enter category description"
            value={categoryDescription}
            autoCapitalize="sentences"
            autoCorrect
            multiline
            numberOfLines={4}
            onChangeText={setCategoryDescription}
            style={styles.descriptionInput}
          />

          <View style={{ marginTop: 24 }}>
            <Button
              text={loading ? "Saving..." : "Save category"}
              onPress={() => void handleAddCategory()}
              disabled={loading}
            />
            <Button
              text="Cancel"
              status="danger"
              onPress={() => navigation.goBack()}
              style={{ marginTop: 12 }}
              disabled={loading}
            />
          </View>
        </ScrollView>
      </Layout>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: {
    flexGrow: 1,
    padding: 22,
    paddingBottom: 48,
  },
  sectionTitle: {
    fontSize: 20,
    marginBottom: 12,
  },
  label: {
    marginTop: 16,
    marginBottom: 8,
    fontWeight: "600",
  },
  descriptionInput: {
    minHeight: 90,
    textAlignVertical: "top",
  },
});
