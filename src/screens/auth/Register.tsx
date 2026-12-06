import React, { useState, useContext } from "react";
import {
  ScrollView,
  TouchableOpacity,
  View,
  KeyboardAvoidingView,
  Image,
  Platform,
  useWindowDimensions,
} from "react-native";
import { AuthStackParamList } from "../../types/navigation";
import {
  getAuth,
  createUserWithEmailAndPassword,
  updateProfile,
} from "firebase/auth";
import { getFirestore, doc, setDoc, serverTimestamp } from "firebase/firestore";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  Layout,
  Text,
  TextInput,
  Button,
  useTheme,
} from "react-native-rapi-ui";
import DropDownPicker from "react-native-dropdown-picker";
import { TextInputMask, MaskService } from "react-native-masked-text";
import { AuthContext } from "../../provider/AuthProvider";
import {
  isMobileBiometricPlatform,
  checkBiometricDeviceSupport,
  saveBiometricCredentials,
  buildFirestoreBiometricsPayload,
} from "./biometricAuth";
import { useAppTheme } from "../../theme/appTheme";

export default function Register({
  navigation,
}: NativeStackScreenProps<AuthStackParamList, "Register">) {
  const { isDarkmode } = useTheme();
  const { colors } = useAppTheme();
  const { width } = useWindowDimensions();
  const wide = width >= 820;
  // Same input colours as the Login screen (both modes)
  const inputStyle = {
    backgroundColor: isDarkmode ? colors.surfaceSubtle : "#FFFFFF",
    borderColor: colors.borderStrong,
  };
  const auth = getAuth();
  const db = getFirestore();
  const { refreshDisplayName } = useContext(AuthContext);
  const [display_name, setDisplayName] = useState<string>("");
  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [confirm_password, setConfirmPassword] = useState<string>("");
  const [genderValue, setGenderValue] = useState<string | null>(null);
  const [genderOpen, setGenderOpen] = useState<boolean>(false);
  const [genderItems, setGenderItems] = useState([
    { label: "Male", value: "Male" },
    { label: "Female", value: "Female" },
  ]);
  const [birth_date, setBirthDate] = useState<string>("");

  // UI state
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // — Validation —————————————————————————————————————————————————————————————
  function validate(): string | null {
    if (!display_name.trim()) return "Display name is required";
    if (!email.trim()) return "Email is required";
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) return "Please enter a valid email address";
    if (password.length < 6) return "Password must be at least 6 characters";
    if (password !== confirm_password) return "Passwords do not match";
    if (!genderValue) return "Gender is required";
    if (!birth_date) return "Birth date is required";
    if (!MaskService.isValid("datetime", birth_date, { format: "DD/MM/YYYY" }))
      return "Birth date is invalid (DD/MM/YYYY)";
    return null;
  }

  // — Register ———————————————————————————————————————————————————————————————
  async function register() {
    // Clear previous error and validate
    setErrorMsg(null);
    const validationError = validate();
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    setLoading(true);
    try {
      // Step 1: Create Firebase Auth account
      await createUserWithEmailAndPassword(auth, email.trim(), password);

      const currentUser = auth.currentUser!;

      // Step 2: Update Auth profile (displayName + photoURL)
      await updateProfile(currentUser, {
        displayName: display_name.trim(),
        photoURL: "-",
      });

      if (currentUser) await refreshDisplayName(display_name.trim());

      // Step 3: Check mobile biometric compatibility & save encrypted credentials locally (mobile only)
      let biometricsField: Record<string, any> | undefined;
      if (isMobileBiometricPlatform()) {
        const biometricSupport = await checkBiometricDeviceSupport();
        const biometricsEnabled = biometricSupport.canAuthenticate
          ? await saveBiometricCredentials({
              uid: currentUser.uid,
              email: email.trim(),
              password,
            })
          : false;

        biometricsField = {
          ...buildFirestoreBiometricsPayload(
            biometricSupport,
            biometricsEnabled
          ),
          enrolledAt: serverTimestamp(),
        };
      }

      // Step 4: Write extended profile + mobile biometrics metadata to Firestore
      await setDoc(doc(db, "users", currentUser.uid), {
        email: currentUser.email,
        displayName: currentUser.displayName,
        photoURL: currentUser.photoURL,
        gender: genderValue,
        birthDate: birth_date,
        ...(biometricsField ? { biometrics: biometricsField } : {}),
        createdAt: serverTimestamp(), // server-side timestamp
      });

      // Step 5: Success
      setLoading(false);
    } catch (error: any) {
      // Single catch for all three async steps above
      setLoading(false);
      setErrorMsg(error.message ?? "Registration failed. Please try again.");
    }
  }
  return (
    <KeyboardAvoidingView behavior="height" enabled style={{ flex: 1 }}>
      <Layout>
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            flexDirection: wide ? "row" : "column",
            backgroundColor: colors.background,
          }}
        >
          <View
            style={{
              flex: 1,
              justifyContent: "center",
              alignItems: "center",
              // Same as Login: page background + divider in dark mode
              backgroundColor: isDarkmode ? colors.background : colors.primarySoft,
              borderRightWidth: wide && isDarkmode ? 1 : 0,
              borderBottomWidth: !wide && isDarkmode ? 1 : 0,
              borderColor: colors.border,
              minHeight: wide ? undefined : 210,
              padding: 24,
            }}
          >
            {/* Brand block, same logo, name and slogan as the Login screen */}
            <View
              style={{
                width: wide ? 164 : 76,
                height: wide ? 164 : 76,
                borderRadius: wide ? 36 : 22,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: isDarkmode ? "#F3F4F6" : "transparent",
                borderWidth: isDarkmode ? 1 : 0,
                borderColor: isDarkmode ? "rgba(255,255,255,0.14)" : "transparent",
              }}
            >
              <Image
                resizeMode="contain"
                style={{
                  height: wide ? 128 : 54,
                  width: wide ? 128 : 54,
                  transform: [{ translateX: wide ? -3 : -2 }],
                }}
                source={require("../../../assets/images/login.png")}
              />
            </View>
            <Text
              fontWeight="bold"
              style={{
                marginTop: wide ? 22 : 12,
                fontSize: wide ? 30 : 23,
                color: colors.text,
                textAlign: "center",
                letterSpacing: -0.3,
              }}
            >
              Personal Management
            </Text>
            <Text
              style={{
                marginTop: wide ? 6 : 4,
                fontSize: wide ? 16 : 14,
                color: isDarkmode ? "#C4C7CE" : colors.textSecondary,
                textAlign: "center",
              }}
            >
              Plan smarter. Live better.
            </Text>
          </View>
          <View
            style={{
              flex: wide ? 1 : 3,
              width: "100%",
              maxWidth: wide ? 660 : undefined,
              paddingHorizontal: wide ? 56 : 24,
              paddingVertical: wide ? 40 : 28,
              backgroundColor: colors.surface,
            }}
          >
            <Text
              fontWeight="bold"
              size="h3"
              style={{
                alignSelf: "center",
                padding: 30,
              }}
            >
              Register
            </Text>
            {errorMsg ? (
              <Text
                style={{
                  color: "#e74c3c",
                  textAlign: "center",
                  marginBottom: 10,
                }}
              >
                {errorMsg}
              </Text>
            ) : null}
            <Text>Display name</Text>
            <TextInput
              containerStyle={{ marginTop: 15, ...inputStyle }}
              placeholder="Enter your name"
              value={display_name}
              autoCapitalize="none"
              autoComplete="off"
              textContentType="none"
              importantForAutofill="no"
              autoCorrect={false}
              onChangeText={(text) => setDisplayName(text)}
            />

            <Text style={{ marginTop: 15 }}>Email</Text>
            <TextInput
              containerStyle={{ marginTop: 15, ...inputStyle }}
              placeholder="Enter your email"
              value={email}
              autoCapitalize="none"
              autoComplete="new-password"
              textContentType="none"
              importantForAutofill="no"
              autoCorrect={false}
              keyboardType="email-address"
              onChangeText={(text) => setEmail(text)}
            />

            <Text style={{ marginTop: 15 }}>Password</Text>
            <TextInput
              containerStyle={{ marginTop: 15, ...inputStyle }}
              placeholder="Enter your password (min. 6 characters)"
              value={password}
              autoCapitalize="none"
              autoComplete="new-password"
              textContentType="oneTimeCode"
              importantForAutofill="no"
              autoCorrect={false}
              secureTextEntry={true}
              onChangeText={(text) => setPassword(text)}
            />

            <Text style={{ marginTop: 15 }}>Confirm password</Text>
            <TextInput
              containerStyle={{ marginTop: 15, ...inputStyle }}
              placeholder="Re-enter your password"
              value={confirm_password}
              autoCapitalize="none"
              autoComplete="new-password"
              textContentType="oneTimeCode"
              importantForAutofill="no"
              autoCorrect={false}
              secureTextEntry={true}
              onChangeText={(text) => setConfirmPassword(text)}
            />

            <Text style={{ marginTop: 15 }}>Gender</Text>
            <View style={{ marginTop: 15, zIndex: 1000 }}>
              <DropDownPicker
                open={genderOpen}
                value={genderValue}
                items={genderItems}
                setOpen={setGenderOpen}
                setValue={setGenderValue}
                setItems={setGenderItems}
                placeholder="Select gender"
                listMode="SCROLLVIEW"
                // Match the inputs (white box in dark mode before)
                style={{ ...inputStyle, borderRadius: 8 }}
                dropDownContainerStyle={inputStyle}
                textStyle={{ color: colors.text }}
                placeholderStyle={{ color: colors.textMuted }}
                theme={isDarkmode ? "DARK" : "LIGHT"}
              />
            </View>

            <Text style={{ marginTop: 15 }}>Birth date</Text>
            <TextInputMask
              type="datetime"
              options={{ format: "DD/MM/YYYY" }}
              placeholder="DD/MM/YYYY"
              placeholderTextColor={colors.textMuted}
              keyboardType={Platform.OS === "web" ? "default" : "number-pad"}
              value={birth_date}
              onChangeText={(text) => setBirthDate(text)}
              style={{
                marginTop: 15,
                width: 180,
                paddingVertical: 10,
                borderWidth: 1,
                borderRadius: 8,
                textAlign: "center",
                ...inputStyle,
                color: colors.text,
              }}
            />
            <Button
              color={colors.primaryStrong}
              text={loading ? "Loading" : "Create an account"}
              onPress={() => {
                register();
              }}
              style={{
                marginTop: 20,
              }}
              disabled={loading}
            />

            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                marginTop: 15,
                justifyContent: "center",
              }}
            >
              <Text size="md">Already have an account?</Text>
              <TouchableOpacity
                onPress={() => {
                  navigation.navigate("Login");
                }}
              >
                <Text
                  size="md"
                  fontWeight="bold"
                  style={{
                    marginLeft: 5,
                    color: colors.primary,
                  }}
                >
                  Login here
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </ScrollView>
      </Layout>
    </KeyboardAvoidingView>
  );
}
