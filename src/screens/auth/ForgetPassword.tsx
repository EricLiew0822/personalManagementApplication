import React, { useState } from "react";
import {
  ScrollView,
  TouchableOpacity,
  View,
  KeyboardAvoidingView,
  Image,
  useWindowDimensions,
} from "react-native";
import { AuthStackParamList } from "../../types/navigation";
import { sendPasswordResetEmail } from "firebase/auth";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  Layout,
  Text,
  TextInput,
  Button,
  useTheme,
} from "react-native-rapi-ui";
import { useAppTheme } from "../../theme/appTheme";
import { auth } from "../../config/firebase";

export default function ForgetPassword({
  navigation,
}: NativeStackScreenProps<AuthStackParamList, "ForgetPassword">) {
  const { isDarkmode } = useTheme();
  const { colors } = useAppTheme();
  const { width } = useWindowDimensions();
  const wide = width >= 820;
  // Same input colours as the Login screen (both modes)
  const inputStyle = {
    backgroundColor: isDarkmode ? colors.surfaceSubtle : "#FFFFFF",
    borderColor: colors.borderStrong,
  };
  const [email, setEmail] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);

  async function forget() {
    setLoading(true);
    await sendPasswordResetEmail(auth, email)
      .then(function () {
        setLoading(false);
        navigation.navigate("Login");
        alert("Your password reset has been sent to your email");
      })
      .catch(function (error) {
        setLoading(false);
        alert(error);
      });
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
              minHeight: wide ? undefined : 220,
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
              maxWidth: wide ? 620 : undefined,
              justifyContent: "center",
              paddingHorizontal: wide ? 56 : 24,
              paddingVertical: wide ? 48 : 28,
              backgroundColor: colors.surface,
            }}
          >
            <Text
              size="h3"
              fontWeight="bold"
              style={{
                alignSelf: "center",
                padding: 30,
              }}
            >
              Reset your password
            </Text>
            <Text>Email</Text>
            <TextInput
              containerStyle={{ marginTop: 15, ...inputStyle }}
              placeholder="Enter your email"
              value={email}
              autoCapitalize="none"
              autoComplete="off"
              autoCorrect={false}
              keyboardType="email-address"
              onChangeText={(text) => setEmail(text)}
            />
            <Button
              color={colors.primaryStrong}
              text={loading ? "Loading" : "Send email"}
              onPress={() => {
                forget();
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
