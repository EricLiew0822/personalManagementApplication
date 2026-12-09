import React, { useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  Alert,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  Text as NativeText,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import {
  Button,
  Layout,
  Text,
  TextInput,
  TopNav,
  useTheme,
} from "react-native-rapi-ui";
import { Ionicons } from "@expo/vector-icons";
import {
  CameraView,
  CameraType,
  BarcodeScanningResult,
  useCameraPermissions,
} from "expo-camera";
import { TextInputMask, MaskService } from "react-native-masked-text";
import { updateProfile, User } from "firebase/auth";
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from "firebase/firestore";
import {
  getDownloadURL,
  getStorage,
  ref as storageRef,
  uploadBytes,
} from "firebase/storage";
import {
  Contact,
  ContactField,
  CreateContactRecord,
  requestPermissionsAsync as requestContactsPermissionsAsync,
} from "expo-contacts";
import QRCode from "react-native-qrcode-svg";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { MainStackParamList } from "../types/navigation";
import { AuthContext } from "../provider/AuthProvider";
import { useAppPreferences } from "../provider/AppPreferencesProvider";
import { useAppTheme } from "../theme/appTheme";
import { auth, db } from "../config/firebase";

type Gender = "Male" | "Female" | "";

function showMessage(title: string, message: string) {
  if (Platform.OS === "web") {
    alert(`${title}: ${message}`);
  } else {
    Alert.alert(title, message);
  }
}

function validPhotoURL(value: unknown): string {
  return typeof value === "string" && /^https?:\/\//i.test(value.trim())
    ? value.trim()
    : "";
}

export default function Profile({
  navigation,
  route,
}: NativeStackScreenProps<MainStackParamList, "ProfileDetails">) {
  const { isDarkmode } = useTheme();
  const { colors } = useAppTheme();
  const { tr } = useAppPreferences();
  const storage = getStorage();
  const { refreshDisplayName } = useContext(AuthContext);
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [takingPicture, setTakingPicture] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [editing, setEditing] = useState(false);

  // Profile fields including Phone
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [phone, setPhone] = useState("");
  const [gender, setGender] = useState<Gender>("");
  const [birthDate, setBirthDate] = useState("");
  const [photoURL, setPhotoURL] = useState("");
  const [capturedPhoto, setCapturedPhoto] = useState<string | null>(null);

  // QR Code generate & scan state
  const [qrvalue, setQrvalue] = useState<string>("");
  const [scanOpen, setScanOpen] = useState<boolean>(false);
  const [scanFacing, setScanFacing] = useState<CameraType>("back");
  const [scanningContact, setScanningContact] = useState<boolean>(false);
  const [hasScanned, setHasScanned] = useState<boolean>(false);
  const [scannedUserInfo, setScannedUserInfo] = useState<string>("");
  const scannedRef = useRef<boolean>(false);

  // 1. VIEW PROFILE & GENERATE QR VALUE: read the current user's document from Firestore.
  const loadProfile = useCallback(async () => {
    const currentUser: User | null = auth.currentUser;
    if (!currentUser) {
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      const docRef = doc(db, "users", currentUser.uid);
      const docSnap: any = await getDoc(docRef);
      const data = docSnap.data();

      setEmail(currentUser.email ?? "");
      setDisplayName(
        typeof data?.displayName === "string"
          ? data.displayName
          : (currentUser.displayName ?? "")
      );
      setPhone(typeof data?.phone === "string" ? data.phone : "");
      setGender(
        data?.gender === "Male" || data?.gender === "Female" ? data.gender : ""
      );
      setBirthDate(typeof data?.birthDate === "string" ? data.birthDate : "");
      setPhotoURL(validPhotoURL(data?.photoURL || currentUser.photoURL));

      if (docSnap.data()) {
        setQrvalue(
          JSON.stringify({
            displayName: docSnap.data().displayName,
            email: docSnap.data().email,
            phone: docSnap.data().phone,
          })
        );
      }
    } catch (error) {
      showMessage(
        "Load failed",
        error instanceof Error ? error.message : "Couldn't read your profile."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  // Refresh after switching back to the Profile tab.
  useFocusEffect(
    useCallback(() => {
      void loadProfile();
    }, [loadProfile])
  );

  // 2. CAMERA ONLY: do not open the photo gallery.
  const openCamera = async () => {
    try {
      if (!permission?.granted) {
        const response = await requestPermission();
        if (!response.granted) {
          showMessage("Camera permission", "Please allow camera access.");
          return;
        }
      }
      setCameraReady(false);
      setCameraOpen(true);
    } catch {
      showMessage("Camera error", "Couldn't open the camera.");
    }
  };

  const takePhoto = async () => {
    if (!cameraRef.current || !cameraReady || takingPicture) return;
    try {
      setTakingPicture(true);
      const result = await cameraRef.current.takePictureAsync({
        quality: 0.7,
        skipProcessing: false,
      });
      if (result?.uri) {
        setCapturedPhoto(result.uri);
        setCameraOpen(false);
      }
    } catch {
      showMessage("Photo error", "Couldn't take a photo. Try again.");
    } finally {
      setTakingPicture(false);
    }
  };

  // 3. STORAGE: upload the captured camera photo and get its download URL.
  const uploadProfilePhoto = async (
    uri: string,
    userId: string
  ): Promise<string> => {
    const response = await fetch(uri);
    const blob = await response.blob();
    const location = storageRef(
      storage,
      `ProfilePictures/${userId}/profile_${Date.now()}.jpg`
    );

    try {
      await uploadBytes(location, blob, { contentType: "image/jpeg" });
      return await getDownloadURL(location);
    } finally {
      const closeable = blob as Blob & { close?: () => void };
      closeable.close?.();
    }
  };

  // 4. EDIT PROFILE: update Firebase Auth + Firestore users/{uid}.
  const saveProfile = async () => {
    const user = auth.currentUser;
    if (!user) {
      showMessage("Login required", "Please log in again.");
      return;
    }
    if (!displayName.trim()) {
      showMessage("Invalid input", "Display name is required.");
      return;
    }
    if (!phone.trim()) {
      showMessage("Invalid input", "Phone number is required.");
      return;
    }
    if (!gender) {
      showMessage("Invalid input", "Select a gender.");
      return;
    }
    if (!MaskService.isValid("datetime", birthDate, { format: "DD/MM/YYYY" })) {
      showMessage("Invalid input", "Birth date must be DD/MM/YYYY.");
      return;
    }

    try {
      setSaving(true);
      let nextPhotoURL = photoURL;
      if (capturedPhoto) {
        nextPhotoURL = await uploadProfilePhoto(capturedPhoto, user.uid);
      }

      await updateProfile(user, {
        displayName: displayName.trim(),
        photoURL: nextPhotoURL || null,
      });

      await refreshDisplayName(displayName.trim());

      await setDoc(
        doc(db, "users", user.uid),
        {
          email: user.email ?? "",
          displayName: displayName.trim(),
          phone: phone.trim(),
          photoURL: nextPhotoURL,
          gender,
          birthDate,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      setQrvalue(
        JSON.stringify({
          displayName: displayName.trim(),
          email: user.email ?? "",
          phone: phone.trim(),
        })
      );

      setPhotoURL(nextPhotoURL);
      setCapturedPhoto(null);
      setEditing(false);
      showMessage("Success", "Profile updated successfully.");
    } catch (error) {
      showMessage(
        "Save failed",
        error instanceof Error ? error.message : "Couldn't save profile."
      );
    } finally {
      setSaving(false);
    }
  };

  const cancelEditing = async () => {
    setCapturedPhoto(null);
    setEditing(false);
    await loadProfile();
  };

  // 5. QR SCANNER & SAVE CONTACT TO PHONE (ONE-TIME ONLY)
  const openScanner = async () => {
    try {
      if (!permission?.granted) {
        const response = await requestPermission();
        if (!response.granted) {
          showMessage("Camera permission", "Please allow camera access to scan QR codes.");
          return;
        }
      }
      scannedRef.current = false;
      setHasScanned(false);
      setScannedUserInfo("");
      setScanOpen(true);
    } catch {
      showMessage("Camera error", "Couldn't open QR scanner.");
    }
  };

  // Account hub shortcuts: ProfileDetails { action: "edit" | "qr" | "scan" }
  const pageScrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const handledActionRef = useRef(false);
  const profileAction = route?.params?.action;
  useEffect(() => {
    if (loading || !profileAction || handledActionRef.current) return;
    // Deferred so the freshly loaded form is rendered first.
    const timer = setTimeout(() => {
      handledActionRef.current = true;
      if (profileAction === "edit") setEditing(true);
      else if (profileAction === "scan") void openScanner();
      else if (profileAction === "qr") pageScrollRef.current?.scrollToEnd({ animated: true });
    }, 150);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, profileAction]);

  const resetScan = () => {
    scannedRef.current = false;
    setHasScanned(false);
    setScannedUserInfo("");
  };

  const toggleScanCameraFacing = () => {
    resetScan();
    setScanFacing((current) => (current === "back" ? "front" : "back"));
  };

  const handleBarCodeScanned = async ({ data }: BarcodeScanningResult) => {
    if (scannedRef.current || scanningContact) return;
    scannedRef.current = true;
    setHasScanned(true);
    setScanningContact(true);

    try {
      let parsed: {
        displayName?: string;
        email?: string;
        phone?: string;
      };

      try {
        parsed = JSON.parse(data);
      } catch {
        setScannedUserInfo(data);
        showMessage("Invalid QR code", "Scanned QR code does not contain valid contact JSON.");
        return;
      }

      const scannedName = (parsed.displayName ?? "").trim();
      const scannedEmail = (parsed.email ?? "").trim();
      const scannedPhone = (parsed.phone ?? "").trim();

      setScannedUserInfo(
        `Name: ${scannedName || "-"}, Email: ${scannedEmail || "-"}, Phone: ${scannedPhone || "-"}`
      );

      if (!scannedName && !scannedPhone && !scannedEmail) {
        showMessage("Invalid contact", "QR code is missing contact details.");
        return;
      }

      if (Platform.OS === "web") {
        showMessage(
          "Mobile-only feature",
          `Scanned: ${scannedName} (${scannedPhone}, ${scannedEmail}). Please scan on an iOS/Android device to save to phone contacts.`
        );
        return;
      }

      const { status } = await requestContactsPermissionsAsync();
      if (status !== "granted") {
        showMessage(
          "Permission denied",
          "Please allow contacts permission to save scanned contact."
        );
        return;
      }

      // Check existing phone contacts so the contact is saved only ONE TIME
      const fields = [
        ContactField.FULL_NAME,
        ContactField.GIVEN_NAME,
        ContactField.PHONES,
        ContactField.EMAILS,
      ] as const;

      const existingContacts = await Contact.getAllDetails(fields);
      const normalizePhone = (num: string) => num.replace(/[\s\-()]/g, "");

      const alreadyExists = existingContacts.some((contact) => {
        const nameMatch =
          Boolean(scannedName) &&
          ((contact.fullName ?? "").trim().toLowerCase() ===
            scannedName.toLowerCase() ||
            (contact.givenName ?? "").trim().toLowerCase() ===
              scannedName.toLowerCase());

        const phoneMatch =
          Boolean(scannedPhone) &&
          contact.phones?.some(
            (p) =>
              Boolean(p.number) &&
              normalizePhone(p.number ?? "") === normalizePhone(scannedPhone)
          );

        const emailMatch =
          Boolean(scannedEmail) &&
          contact.emails?.some(
            (e) =>
              (e.address ?? "").trim().toLowerCase() ===
              scannedEmail.toLowerCase()
          );

        return nameMatch || phoneMatch || emailMatch;
      });

      if (alreadyExists) {
        showMessage(
          "Contact already exists",
          `${scannedName || "Contact"} already exists in your phone.`
        );
        return;
      }

      // Create new contact in Phone Contacts (not Firestore) using new expo-contacts class API
      const newContactDetails: CreateContactRecord = {
        givenName: scannedName || "Contact",
        familyName: "",
        phones: scannedPhone
          ? [{ label: "mobile", number: scannedPhone }]
          : [],
      };

      const newContact = await Contact.create(newContactDetails);
      if (scannedEmail) {
        await newContact.addEmail({
          label: "work",
          address: scannedEmail,
        });
      }

      showMessage("Alert", `Success, Contact created with ID: ${newContact.id}`);
    } catch (error) {
      showMessage(
        "Contact error",
        error instanceof Error ? error.message : "Couldn't save contact."
      );
    } finally {
      setScanningContact(false);
    }
  };

  const previewURI = capturedPhoto || photoURL;
  const pageBackground = colors.background;
  const fieldText = colors.text;

  // Camera preview for taking profile picture
  if (cameraOpen) {
    return (
      <Layout backgroundColor={pageBackground}>
        <TopNav
          middleContent="Take profile photo"
          backgroundColor={colors.surface}
          borderColor={colors.border}
          middleTextStyle={{ color: colors.text }}
        />
        <View style={[styles.cameraPage, { backgroundColor: pageBackground }]}>
          <CameraView
            ref={cameraRef}
            style={styles.camera}
            facing="front"
            onCameraReady={() => setCameraReady(true)}
          />
          <View style={styles.cameraControls}>
            <Button
              color={colors.primaryStrong}
              text={takingPicture ? "Taking photo..." : "Capture photo"}
              onPress={() => void takePhoto()}
              disabled={!cameraReady || takingPicture}
              style={{ marginBottom: 12 }}
            />
            <Button
              text="Cancel camera"
              status="danger"
              onPress={() => setCameraOpen(false)}
              disabled={takingPicture}
            />
          </View>
        </View>
      </Layout>
    );
  }

  // Camera preview for scanning Contact QR Code
  if (scanOpen) {
    return (
      <Layout backgroundColor={pageBackground}>
        <TopNav
          middleContent="QR code scan"
          leftContent={
            <Ionicons
              name="chevron-back"
              size={20}
              color={colors.text}
            />
          }
          leftAction={() => setScanOpen(false)}
          backgroundColor={colors.surface}
          borderColor={colors.border}
          middleTextStyle={{ color: colors.text }}
        />
        <View style={styles.scanContainer}>
          <CameraView
            style={styles.scanCamera}
            facing={scanFacing}
            barcodeScannerSettings={{
              barcodeTypes: ["qr"],
            }}
            onBarcodeScanned={
              hasScanned ? undefined : handleBarCodeScanned
            }
          >
            <View style={styles.scanOverlay}>
              <View style={styles.scanArea} />
              <Text style={styles.scanText}>Scan contact QR code</Text>
            </View>

            <View style={styles.flipButtonContainer}>
              <TouchableOpacity
                style={styles.flipButton}
                onPress={toggleScanCameraFacing}
                disabled={scanningContact}
              >
                <Text style={styles.flipButtonText}>Flip camera</Text>
              </TouchableOpacity>
            </View>
          </CameraView>

          <View
            style={[
              styles.scanBottomPanel,
              { backgroundColor: pageBackground },
            ]}
          >
            <Text style={styles.scannedResultText}>
              {scannedUserInfo
                ? `Scanned: ${scannedUserInfo}`
                : tr("No QR code scanned yet.")}
            </Text>

            <Button
              color={colors.primaryStrong}
              text={tr("Start scan again")}
              onPress={resetScan}
              disabled={scanningContact || !hasScanned}
            />
          </View>
        </View>
      </Layout>
    );
  }

  return (
    <Layout backgroundColor={pageBackground}>
      <TopNav
        middleContent={tr("My profile")}
        leftContent={
          navigation.canGoBack() ? (
            <Ionicons name="chevron-back" size={20} color={colors.text} />
          ) : undefined
        }
        leftAction={() => {
          if (navigation.canGoBack()) navigation.goBack();
        }}
        backgroundColor={colors.surface}
        borderColor={colors.border}
        middleTextStyle={{ color: colors.text }}
      />
      <ScrollView
        ref={pageScrollRef}
        contentContainerStyle={[
          styles.page,
          { backgroundColor: pageBackground },
        ]}
      >
        {loading ? (
          <Text style={styles.center}>{tr("Loading profile...")}</Text>
        ) : (
          <>
            <View style={styles.avatarWrapper}>
              {previewURI ? (
                <Image source={{ uri: previewURI }} style={styles.avatar} />
              ) : (
                <View style={[styles.avatar, styles.avatarPlaceholder]}>
                  <Ionicons name="person-outline" size={48} color={colors.textMuted} />
                </View>
              )}
              {editing ? (
                <Button
                  color={colors.primaryStrong}
                  text={tr(capturedPhoto ? "Retake photo" : "Take profile photo")}
                  onPress={() => void openCamera()}
                  style={{ marginTop: 12 }}
                  disabled={saving}
                />
              ) : null}
            </View>

            <Text fontWeight="bold" style={styles.sectionTitle}>
              {tr("Personal information")}
            </Text>

            <NativeText style={[styles.readOnly, { color: fieldText }]}>
              {email}
            </NativeText>

            <Text style={styles.label}>{tr("Display name")}</Text>
            {editing ? (
              <TextInput
                value={displayName}
                onChangeText={setDisplayName}
                placeholder={tr("Enter your display name")}
                autoCorrect={false}
              />
            ) : (
              <NativeText style={[styles.readOnly, { color: fieldText }]}>
                {displayName || "-"}
              </NativeText>
            )}

            <Text style={styles.label}>{tr("Phone")}</Text>
            {editing ? (
              <TextInput
                value={phone}
                onChangeText={setPhone}
                placeholder={tr("Enter your phone number (e.g. +60123456789)")}
                keyboardType={
                  Platform.OS === "web" ? "default" : "phone-pad"
                }
                autoCorrect={false}
              />
            ) : (
              <NativeText style={[styles.readOnly, { color: fieldText }]}>
                {phone || "-"}
              </NativeText>
            )}

            <Text style={styles.label}>{tr("Gender")}</Text>
            {editing ? (
              <View style={styles.genderRow}>
                {(["Male", "Female"] as const).map((value) => (
                  <Pressable
                    key={value}
                    onPress={() => setGender(value)}
                    style={[
                      styles.genderButton,
                      {
                        backgroundColor:
                          gender === value ? colors.primaryStrong : colors.surfaceSubtle,
                      },
                    ]}
                  >
                    <Text
                      style={{ color: gender === value ? "#FFF" : fieldText }}
                    >
                      {tr(value)}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : (
              <NativeText style={[styles.readOnly, { color: fieldText }]}>
                {gender ? tr(gender) : "-"}
              </NativeText>
            )}

            <Text style={styles.label}>{tr("Birth date (DD/MM/YYYY)")}</Text>
            {editing ? (
              <TextInputMask
                type="datetime"
                options={{ format: "DD/MM/YYYY" }}
                value={birthDate}
                onChangeText={setBirthDate}
                placeholder="DD/MM/YYYY"
                keyboardType={
                  Platform.OS === "web" ? "default" : "number-pad"
                }
                placeholderTextColor="#777"
                style={[
                  styles.dateInput,
                  {
                    color: fieldText,
                    borderColor: isDarkmode ? "#777" : "#CCC",
                  },
                ]}
              />
            ) : (
              <NativeText style={[styles.readOnly, { color: fieldText }]}>
                {birthDate || "-"}
              </NativeText>
            )}

            {!editing ? (
              <Button
                color={colors.primaryStrong}
                text={tr("Edit profile")}
                onPress={() => setEditing(true)}
                style={{ marginTop: 24 }}
              />
            ) : (
              <View style={{ marginTop: 24 }}>
                <Button
                  color={colors.primaryStrong}
                  text={tr(saving ? "Saving..." : "Save changes")}
                  onPress={() => void saveProfile()}
                  disabled={saving}
                />
                <Button
                  text={tr("Cancel editing")}
                  status="danger"
                  onPress={() => void cancelEditing()}
                  style={{ marginTop: 12 }}
                  disabled={saving}
                />
              </View>
            )}

            {/* Embedded Contact QR Code & Scan Button at Bottom */}
            <View style={[styles.qrSection, { backgroundColor: colors.surfaceSubtle }]}>
              <Text fontWeight="bold" style={styles.qrTitle}>
                {tr("My contact QR code")}
              </Text>
              <View style={styles.qrWrapper}>
                <QRCode
                  value={qrvalue || "NA"}
                  size={220}
                  color="black"
                  backgroundColor="white"
                />
              </View>

              <Button
                color={colors.primaryStrong}
                text={tr("Scan QR code")}
                status="info"
                onPress={() => void openScanner()}
                style={{ marginTop: 16, width: "100%" }}
              />
            </View>
          </>
        )}
      </ScrollView>
    </Layout>
  );
}

const styles = StyleSheet.create({
  page: {
    flexGrow: 1,
    padding: 22,
    paddingBottom: 48,
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
  },
  center: {
    textAlign: "center",
    marginTop: 45,
  },
  avatarWrapper: {
    alignItems: "center",
    marginTop: 18,
    marginBottom: 26,
  },
  avatar: {
    width: 132,
    height: 132,
    borderRadius: 66,
  },
  avatarPlaceholder: {
    backgroundColor: "#D7DAE2",
    alignItems: "center",
    justifyContent: "center",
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
  readOnly: {
    borderRadius: 8,
    backgroundColor: "#88888822",
    paddingHorizontal: 12,
    paddingVertical: 13,
  },
  genderRow: {
    flexDirection: "row",
    gap: 12,
  },
  genderButton: {
    flex: 1,
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: "center",
  },
  dateInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: "#88888822",
  },
  cameraPage: {
    flex: 1,
    padding: 16,
  },
  camera: {
    flex: 1,
    minHeight: 250,
    borderRadius: 14,
    overflow: "hidden",
  },
  cameraControls: {
    marginTop: 16,
    marginBottom: 10,
  },
  qrSection: {
    marginTop: 32,
    alignItems: "center",
    padding: 18,
    borderRadius: 12,
    backgroundColor: "#88888822",
  },
  qrTitle: {
    fontSize: 18,
    marginBottom: 14,
  },
  qrWrapper: {
    padding: 14,
    backgroundColor: "white",
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  scanContainer: {
    flex: 1,
  },
  scanCamera: {
    flex: 1,
  },
  scanOverlay: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  scanArea: {
    width: 250,
    height: 250,
    borderWidth: 3,
    borderColor: "#FFF",
    borderRadius: 12,
    backgroundColor: "transparent",
  },
  scanText: {
    color: "#FFF",
    marginTop: 15,
    fontSize: 16,
    fontWeight: "bold",
    backgroundColor: "rgba(0,0,0,0.5)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  flipButtonContainer: {
    position: "absolute",
    bottom: 24,
    alignSelf: "center",
  },
  flipButton: {
    backgroundColor: "rgba(0,0,0,0.8)",
    paddingVertical: 10,
    paddingHorizontal: 22,
    borderRadius: 10,
  },
  flipButtonText: {
    color: "#FFF",
    fontSize: 16,
    fontWeight: "bold",
  },
  scanBottomPanel: {
    padding: 16,
  },
  scannedResultText: {
    textAlign: "center",
    marginBottom: 12,
  },
});
