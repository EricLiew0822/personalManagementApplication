import { Platform } from "react-native";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";

export type BiometricAuthTypeName = "Fingerprint";

export interface BiometricDeviceSupport {
  isMobileNative: boolean;
  hasHardware: boolean;
  isEnrolled: boolean;
  securityLevel: number;
  supportsTouchId: boolean;
  supportsDevicePin: boolean;
  canAuthenticate: boolean;
  supportedTypes: BiometricAuthTypeName[];
  availableMethods: string[];
  rawTypeValues: number[];
}

export interface BiometricCredentials {
  uid: string;
  email: string;
  password: string;
}

export interface FirestoreBiometricsData {
  enabled: boolean;
  hasHardware: boolean;
  isEnrolled: boolean;
  securityLevel: number;
  supportedTypes: BiometricAuthTypeName[];
  availableMethods: string[];
  rawTypeValues: number[];
  platform: string;
}

const BIOMETRIC_CREDENTIALS_KEY = "biometric_auth_credentials";

export const isMobileBiometricPlatform = (): boolean => Platform.OS !== "web";

/**
 * Checks device Touch ID (Fingerprint) & screen PIN compatibility following
 * src/screens/MyModule/MyLocalAuthentication.tsx (Face ID excluded).
 */
export async function checkBiometricDeviceSupport(): Promise<BiometricDeviceSupport> {
  if (!isMobileBiometricPlatform()) {
    return {
      isMobileNative: false,
      hasHardware: false,
      isEnrolled: false,
      securityLevel: LocalAuthentication.SecurityLevel.NONE,
      supportsTouchId: false,
      supportsDevicePin: false,
      canAuthenticate: false,
      supportedTypes: [],
      availableMethods: [],
      rawTypeValues: [],
    };
  }

  try {
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    const isEnrolled = await LocalAuthentication.isEnrolledAsync();
    const securityLevel = await LocalAuthentication.getEnrolledLevelAsync();

    let supportedTypes: BiometricAuthTypeName[] = [];
    let rawTypeValues: number[] = [];

    if (hasHardware) {
      const types =
        await LocalAuthentication.supportedAuthenticationTypesAsync();
      const fingerprintOnly = types.filter(
        (type) => type === LocalAuthentication.AuthenticationType.FINGERPRINT
      );
      rawTypeValues = fingerprintOnly;
      supportedTypes = fingerprintOnly.map(() => "Fingerprint");
    }

    const supportsTouchId =
      hasHardware &&
      isEnrolled &&
      supportedTypes.includes("Fingerprint");
    const supportsDevicePin =
      securityLevel >= LocalAuthentication.SecurityLevel.SECRET;

    const availableMethods: string[] = [];
    if (supportsTouchId) {
      availableMethods.push("Touch ID / Fingerprint");
    }
    if (supportsDevicePin) {
      availableMethods.push("Device PIN");
    }

    // Support enrolled Touch ID / Fingerprint and/or device screen PIN/Passcode only
    const canAuthenticate = supportsTouchId || supportsDevicePin;

    return {
      isMobileNative: true,
      hasHardware,
      isEnrolled,
      securityLevel,
      supportsTouchId,
      supportsDevicePin,
      canAuthenticate,
      supportedTypes,
      availableMethods,
      rawTypeValues,
    };
  } catch {
    return {
      isMobileNative: true,
      hasHardware: false,
      isEnrolled: false,
      securityLevel: LocalAuthentication.SecurityLevel.NONE,
      supportsTouchId: false,
      supportsDevicePin: false,
      canAuthenticate: false,
      supportedTypes: [],
      availableMethods: [],
      rawTypeValues: [],
    };
  }
}

/**
 * Stores login credentials encrypted in OS Keychain / Keystore (device-only).
 * Never stores secrets in Firestore.
 */
export async function saveBiometricCredentials(
  credentials: BiometricCredentials
): Promise<boolean> {
  if (!isMobileBiometricPlatform()) return false;
  try {
    const available = await SecureStore.isAvailableAsync();
    if (!available) return false;

    await SecureStore.setItemAsync(
      BIOMETRIC_CREDENTIALS_KEY,
      JSON.stringify(credentials),
      {
        keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      }
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Retrieves encrypted credentials from SecureStore after local verification.
 */
export async function getBiometricCredentials(): Promise<BiometricCredentials | null> {
  if (!isMobileBiometricPlatform()) return null;
  try {
    const available = await SecureStore.isAvailableAsync();
    if (!available) return null;

    const raw = await SecureStore.getItemAsync(BIOMETRIC_CREDENTIALS_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as Partial<BiometricCredentials>;
    if (
      typeof parsed?.uid === "string" &&
      typeof parsed?.email === "string" &&
      typeof parsed?.password === "string" &&
      parsed.email.trim().length > 0 &&
      parsed.password.length > 0
    ) {
      return {
        uid: parsed.uid,
        email: parsed.email,
        password: parsed.password,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Clears stale credentials from SecureStore (e.g. after password change).
 */
export async function clearBiometricCredentials(): Promise<void> {
  if (!isMobileBiometricPlatform()) return;
  try {
    const available = await SecureStore.isAvailableAsync();
    if (!available) return;
    await SecureStore.deleteItemAsync(BIOMETRIC_CREDENTIALS_KEY);
  } catch {
    // Ignore deletion errors
  }
}

/**
 * Returns the login button label for Touch ID / Device Screen PIN authentication.
 */
export function getBiometricButtonLabel(
  _support: BiometricDeviceSupport | null
): string {
  return "Log in with biometrics";
}

/**
 * Triggers native Touch ID (Fingerprint) or Device Screen PIN (Passcode) authentication.
 * Face ID is excluded; Touch ID devices prompt fingerprint first with PIN fallback,
 * and other devices prompt Screen PIN directly.
 */
export async function authenticateWithDeviceBiometrics(
  support?: BiometricDeviceSupport | null
): Promise<LocalAuthentication.LocalAuthenticationResult> {
  if (!isMobileBiometricPlatform()) {
    return { success: false, error: "not_available" };
  }

  // On iOS Touch ID devices, attempt Touch ID first and fall back to PIN/Passcode if needed
  if (Platform.OS === "ios" && support?.supportsTouchId) {
    const touchResult = await LocalAuthentication.authenticateAsync({
      promptMessage: "Authenticate with Touch ID to continue",
      cancelLabel: "Cancel",
      fallbackLabel: "Use PIN / passcode",
      disableDeviceFallback: true,
    });

    if (touchResult.success) {
      return touchResult;
    }

    const errCode = String(touchResult.error ?? "");
    const shouldFallbackToPin =
      errCode === "user_fallback" ||
      errCode === "authentication_failed" ||
      errCode === "lockout" ||
      errCode === "not_enrolled" ||
      errCode === "not_available";

    if (!shouldFallbackToPin) {
      return touchResult;
    }
  }

  // Android uses strong biometrics (Fingerprint/Touch ID) + Device PIN fallback (blocking 2D face unlock);
  // iOS uses Screen PIN / Passcode (since NSFaceIDUsageDescription is disabled).
  const promptMessage = support?.supportsTouchId
    ? "Authenticate with Touch ID or PIN to continue"
    : "Authenticate with PIN to continue";

  return LocalAuthentication.authenticateAsync({
    promptMessage,
    cancelLabel: "Cancel",
    fallbackLabel: "Use PIN / passcode",
    disableDeviceFallback: false,
    requireConfirmation: false,
    biometricsSecurityLevel: "strong",
  });
}

/**
 * Builds non-sensitive biometric metadata for Firestore users/{uid}.
 */
export function buildFirestoreBiometricsPayload(
  support: BiometricDeviceSupport,
  enabled: boolean
): FirestoreBiometricsData {
  return {
    enabled,
    hasHardware: support.hasHardware,
    isEnrolled: support.isEnrolled,
    securityLevel: support.securityLevel,
    supportedTypes: support.supportedTypes,
    availableMethods: support.availableMethods,
    rawTypeValues: support.rawTypeValues,
    platform: Platform.OS,
  };
}
