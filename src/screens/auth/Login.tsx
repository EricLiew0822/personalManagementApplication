import React, { useState, useEffect } from "react";
import {
  ScrollView,
  TouchableOpacity,
  View,
  KeyboardAvoidingView,
  Image,
  Platform,
  Alert,
  ActivityIndicator,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { AuthStackParamList } from "../../types/navigation";
import { getAuth, signInWithEmailAndPassword, signOut } from "firebase/auth";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} from "firebase/firestore";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  Layout,
  Text,
  TextInput,
  Button,
  useTheme,
} from "react-native-rapi-ui";
import {
  isMobileBiometricPlatform,
  checkBiometricDeviceSupport,
  saveBiometricCredentials,
  getBiometricCredentials,
  clearBiometricCredentials,
  authenticateWithDeviceBiometrics,
  buildFirestoreBiometricsPayload,
  getBiometricButtonLabel,
  BiometricDeviceSupport,
} from "./biometricAuth";
import { useAppTheme } from "../../theme/appTheme";

export default function Login({
  navigation,
}: NativeStackScreenProps<AuthStackParamList, "Login">) {
  const { isDarkmode } = useTheme();
  const { colors, toggleTheme } = useAppTheme();
  const { width } = useWindowDimensions();
  const wide = width >= 820;
  const auth = getAuth();
  const db = getFirestore();
  const isMobileNative = isMobileBiometricPlatform();
  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [biometricLoading, setBiometricLoading] = useState<boolean>(false);
  const [biometricMaskedPassword, setBiometricMaskedPassword] = useState<
    string | null
  >(null);
  const [deviceSupport, setDeviceSupport] =
    useState<BiometricDeviceSupport | null>(null);

  useEffect(() => {
    if (!isMobileNative) return;
    let active = true;
    void checkBiometricDeviceSupport().then((support) => {
      if (active) setDeviceSupport(support);
    });
    return () => {
      active = false;
    };
  }, [isMobileNative]);

  const showAlert = (title: string, message: string) => {
    if (Platform.OS === "web") {
      alert(message);
    } else {
      Alert.alert(title, message);
    }
  };

  async function login() {
    setLoading(true);
    try {
      const trimmedEmail = email.trim();
      const credential = await signInWithEmailAndPassword(
        auth,
        trimmedEmail,
        password
      );

      // Mobile only: cache encrypted credentials in SecureStore & sync biometrics metadata to Firestore
      if (isMobileNative && credential.user) {
        try {
          const support = await checkBiometricDeviceSupport();
          if (support.canAuthenticate) {
            const saved = await saveBiometricCredentials({
              uid: credential.user.uid,
              email: trimmedEmail,
              password,
            });
            await setDoc(
              doc(db, "users", credential.user.uid),
              {
                biometrics: {
                  ...buildFirestoreBiometricsPayload(support, saved),
                  updatedAt: serverTimestamp(),
                },
              },
              { merge: true }
            );
          }
        } catch {
          // Non-blocking: do not interrupt successful login
        }
      }
    } catch (error: any) {
      // Handle Errors here.
      const errorMessage = error?.message ?? "Login failed. Please try again.";
      setLoading(false);
      showAlert("Login failed", errorMessage);
    }
  }

  async function loginWithBiometrics() {
    if (!isMobileNative) return;
    setBiometricLoading(true);
    setBiometricMaskedPassword(null);
    try {
      // 1. Verify device compatibility (Touch ID / Fingerprint or Screen PIN)
      const support = await checkBiometricDeviceSupport();
      if (!support.canAuthenticate) {
        showAlert(
          "Biometrics unavailable",
          support.hasHardware
            ? "Please enroll Touch ID / Fingerprint or set a device passcode/PIN in your device settings first."
            : "This device does not have Touch ID / Fingerprint or a screen lock PIN enabled."
        );
        return;
      }

      // 2. Ensure encrypted credentials exist in SecureStore
      const savedCredentials = await getBiometricCredentials();
      if (!savedCredentials) {
        showAlert(
          "No saved account",
          "Please register or sign in once with your email and password on this device to enable Touch ID / PIN login."
        );
        return;
      }

      // 3. Prompt native Touch ID (Fingerprint) or Screen PIN (Passcode) authentication
      const authResult = await authenticateWithDeviceBiometrics(support);
      if (!authResult.success) {
        if (
          authResult.error !== "user_cancel" &&
          authResult.error !== "app_cancel" &&
          authResult.error !== "system_cancel"
        ) {
          showAlert(
            "Authentication failed",
            "Couldn't verify your Touch ID / fingerprint or screen PIN. Please try again."
          );
        }
        return;
      }

      // 4. Populate email and "*"-masked password directly in the input columns before navigating
      setEmail(savedCredentials.email);
      setPassword(savedCredentials.password);
      setBiometricMaskedPassword("*".repeat(savedCredentials.password.length));
      await new Promise((resolve) => setTimeout(resolve, 900));

      // 5. Sign in to Firebase using the SecureStore credentials
      const credential = await signInWithEmailAndPassword(
        auth,
        savedCredentials.email,
        savedCredentials.password
      );

      // 6. Verify Firestore biometrics flag & record last biometric login (non-blocking if missing)
      try {
        const userDocRef = doc(db, "users", credential.user.uid);
        const snap = await getDoc(userDocRef);
        const existingBiometrics = snap.exists()
          ? snap.data()?.biometrics
          : undefined;

        if (existingBiometrics && existingBiometrics.enabled === false) {
          await signOut(auth);
          showAlert(
            "Biometric login disabled",
            "Biometric login is disabled for this account. Please sign in with email and password."
          );
          return;
        }

        await setDoc(
          userDocRef,
          {
            biometrics: {
              ...buildFirestoreBiometricsPayload(support, true),
              lastBiometricLoginAt: serverTimestamp(),
            },
          },
          { merge: true }
        );
      } catch {
        // Non-blocking Firestore metadata sync
      }
    } catch (error: any) {
      const code = error?.code ?? "";
      if (
        code === "auth/invalid-credential" ||
        code === "auth/wrong-password" ||
        code === "auth/user-not-found"
      ) {
        await clearBiometricCredentials();
        showAlert(
          "Credentials outdated",
          "Your saved credentials are no longer valid. Please sign in with your email and password."
        );
      } else {
        showAlert(
          "Biometric login failed",
          error?.message ?? "Couldn't sign in with biometrics."
        );
      }
    } finally {
      setBiometricLoading(false);
      setBiometricMaskedPassword(null);
    }
  }
  const renderFormFields = (compact: boolean) => (
    <>
      <Text style={{ fontWeight: "600", color: colors.text }}>Email</Text>
      <TextInput
        containerStyle={{
          marginTop: compact ? 7 : 8,
          backgroundColor: isDarkmode ? colors.surfaceSubtle : "#FFFFFF",
          borderColor: colors.borderStrong,
        }}
        placeholder="Enter your email"
        value={email}
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect={false}
        keyboardType="email-address"
        onChangeText={(text) => setEmail(text)}
      />

      <Text style={{ marginTop: 14, fontWeight: "600", color: colors.text }}>
        Password
      </Text>
      <TextInput
        containerStyle={{
          marginTop: compact ? 7 : 8,
          backgroundColor: isDarkmode ? colors.surfaceSubtle : "#FFFFFF",
          borderColor: colors.borderStrong,
        }}
        placeholder="Enter your password"
        value={biometricMaskedPassword ?? password}
        autoCapitalize="none"
        autoComplete="off"
        autoCorrect={false}
        secureTextEntry={!biometricMaskedPassword}
        editable={!biometricMaskedPassword}
        onChangeText={(text) => setPassword(text)}
      />

      {compact ? (
        <TouchableOpacity
          onPress={() => navigation.navigate("ForgetPassword")}
          style={{ alignSelf: "flex-end", marginTop: 10 }}
        >
          <Text
            size="sm"
            fontWeight="bold"
            style={{ color: colors.primary }}
          >
            Forgot password?
          </Text>
        </TouchableOpacity>
      ) : null}

      {biometricMaskedPassword ? (
        <View
          style={{
            marginTop: 14,
            paddingVertical: 14,
            paddingHorizontal: 16,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: "#10B981",
            backgroundColor: isDarkmode
              ? "rgba(16, 185, 129, 0.12)"
              : "rgba(16, 185, 129, 0.08)",
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 10,
          }}
        >
          <ActivityIndicator size="small" color="#10B981" />
          <Text
            size="md"
            fontWeight="bold"
            style={{ color: "#10B981", textAlign: "center" }}
          >
            Signing in...
          </Text>
        </View>
      ) : null}

      <Button
        color={colors.primaryStrong}
        text={loading ? "Loading" : "Continue"}
        onPress={() => {
          login();
        }}
        style={{
          marginTop: compact ? 18 : 20,
        }}
        disabled={loading || biometricLoading}
      />

      {isMobileNative ? (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={getBiometricButtonLabel(deviceSupport)}
          onPress={() => {
            void loginWithBiometrics();
          }}
          disabled={loading || biometricLoading}
          activeOpacity={0.78}
          style={{
            marginTop: 10,
            height: 46,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: colors.borderStrong,
            backgroundColor: colors.surfaceSubtle,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            opacity: loading || biometricLoading ? 0.6 : 1,
          }}
        >
          <Ionicons
            name="finger-print-outline"
            size={18}
            color={colors.text}
          />
          <Text size="md" fontWeight="bold" style={{ color: colors.text }}>
            {biometricMaskedPassword
              ? "Signing in..."
              : biometricLoading
              ? "Authenticating..."
              : getBiometricButtonLabel(deviceSupport)}
          </Text>
        </TouchableOpacity>
      ) : null}
    </>
  );

  const renderThemeToggle = () => (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`Switch to ${isDarkmode ? "light" : "dark"} mode`}
      onPress={toggleTheme}
      activeOpacity={0.75}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingHorizontal: 16,
        paddingVertical: 9,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceSubtle,
      }}
    >
      <Ionicons
        name={isDarkmode ? "sunny-outline" : "moon-outline"}
        size={16}
        color={colors.text}
      />
      <Text size="sm" fontWeight="bold" style={{ color: colors.text }}>
        {isDarkmode ? "Switch to light mode" : "Switch to dark mode"}
      </Text>
    </TouchableOpacity>
  );

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      enabled
      style={{ flex: 1 }}
    >
      <Layout style={{ backgroundColor: colors.background }}>
        {wide ? (
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              flexGrow: 1,
              flexDirection: "row",
              backgroundColor: colors.background,
            }}
          >
            <View
              style={{
                flex: 1,
                justifyContent: "center",
                alignItems: "center",
                backgroundColor: isDarkmode
                  ? colors.background
                  : colors.primarySoft,
                borderRightWidth: isDarkmode ? 1 : 0,
                borderColor: colors.border,
                paddingHorizontal: 24,
                paddingVertical: 36,
              }}
            >
              <View
                style={{
                  alignItems: "center",
                  justifyContent: "center",
                  paddingBottom: 44,
                }}
              >
                <View
                  style={{
                    width: 164,
                    height: 164,
                    borderRadius: 36,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: isDarkmode ? "#F3F4F6" : "transparent",
                    borderWidth: isDarkmode ? 1 : 0,
                    borderColor: isDarkmode
                      ? "rgba(255,255,255,0.14)"
                      : "transparent",
                  }}
                >
                  <Image
                    resizeMode="contain"
                    style={{
                      height: 128,
                      width: 128,
                      transform: [{ translateX: -3 }],
                    }}
                    source={require("../../../assets/images/login.png")}
                  />
                </View>
                <Text
                  fontWeight="bold"
                  style={{
                    marginTop: 22,
                    fontSize: 30,
                    color: colors.text,
                    textAlign: "center",
                    letterSpacing: -0.3,
                  }}
                >
                  Personal Management
                </Text>
                <Text
                  style={{
                    marginTop: 6,
                    fontSize: 16,
                    color: isDarkmode ? "#C4C7CE" : colors.textSecondary,
                    textAlign: "center",
                  }}
                >
                  Plan smarter. Live better.
                </Text>
              </View>
            </View>

            <View
              style={{
                flex: 1,
                width: "100%",
                maxWidth: 620,
                justifyContent: "space-between",
                paddingHorizontal: 56,
                paddingTop: 48,
                paddingBottom: 36,
                backgroundColor: colors.surface,
              }}
            >
              <View style={{ flex: 1, justifyContent: "center" }}>
                <Text
                  fontWeight="bold"
                  style={{
                    alignSelf: "center",
                    marginBottom: 20,
                    color: colors.text,
                  }}
                  size="h3"
                >
                  Login
                </Text>
                {renderFormFields(false)}
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    marginTop: 16,
                    justifyContent: "center",
                  }}
                >
                  <Text size="md">{"Don't have an account?"}</Text>
                  <TouchableOpacity
                    onPress={() => navigation.navigate("Register")}
                  >
                    <Text
                      size="md"
                      fontWeight="bold"
                      style={{ marginLeft: 5, color: colors.primary }}
                    >
                      Register here
                    </Text>
                  </TouchableOpacity>
                </View>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    marginTop: 10,
                    justifyContent: "center",
                  }}
                >
                  <TouchableOpacity
                    onPress={() => navigation.navigate("ForgetPassword")}
                  >
                    <Text
                      size="md"
                      fontWeight="bold"
                      style={{ color: colors.primary }}
                    >
                      Forgot password?
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              <View style={{ alignItems: "center", paddingTop: 20 }}>
                {renderThemeToggle()}
              </View>
            </View>
          </ScrollView>
        ) : (
          <ScrollView
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              flexGrow: 1,
              justifyContent: "center",
              paddingHorizontal: 20,
              paddingVertical: 24,
              backgroundColor: colors.background,
            }}
          >
            {/* Compact Centered Mobile Brand Header */}
            <View
              style={{
                alignItems: "center",
                marginBottom: 22,
              }}
            >
              <View
                style={{
                  width: 76,
                  height: 76,
                  borderRadius: 22,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: isDarkmode ? "#F3F4F6" : colors.primarySoft,
                  borderWidth: 1,
                  borderColor: isDarkmode
                    ? "rgba(255,255,255,0.12)"
                    : "#F5D2CE",
                }}
              >
                <Image
                  resizeMode="contain"
                  style={{
                    height: 54,
                    width: 54,
                    transform: [{ translateX: -2 }],
                  }}
                  source={require("../../../assets/images/login.png")}
                />
              </View>
              <Text
                fontWeight="bold"
                style={{
                  marginTop: 12,
                  fontSize: 23,
                  color: colors.text,
                  textAlign: "center",
                  letterSpacing: -0.3,
                }}
              >
                Personal Management
              </Text>
              <Text
                style={{
                  marginTop: 4,
                  fontSize: 14,
                  color: isDarkmode ? "#B8BCC4" : colors.textSecondary,
                  textAlign: "center",
                }}
              >
                Plan smarter. Live better.
              </Text>
            </View>

            {/* Elevated Rounded Mobile Login Card */}
            <View
              style={{
                backgroundColor: colors.surface,
                borderRadius: 20,
                borderWidth: 1,
                borderColor: colors.border,
                paddingHorizontal: 20,
                paddingVertical: 22,
              }}
            >
              <Text
                fontWeight="bold"
                style={{ fontSize: 20, color: colors.text }}
              >
                Welcome back
              </Text>
              <Text
                style={{
                  marginTop: 3,
                  marginBottom: 18,
                  fontSize: 13.5,
                  color: colors.textSecondary,
                }}
              >
                Sign in to your workspace
              </Text>

              {renderFormFields(true)}
            </View>

            {/* Balanced Mobile Footer */}
            <View
              style={{
                alignItems: "center",
                marginTop: 20,
                gap: 14,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text size="md" style={{ color: colors.textSecondary }}>
                  {"Don't have an account?"}
                </Text>
                <TouchableOpacity
                  onPress={() => navigation.navigate("Register")}
                >
                  <Text
                    size="md"
                    fontWeight="bold"
                    style={{ marginLeft: 5, color: colors.primary }}
                  >
                    Register here
                  </Text>
                </TouchableOpacity>
              </View>

              {renderThemeToggle()}
            </View>
          </ScrollView>
        )}
      </Layout>
    </KeyboardAvoidingView>
  );
}
