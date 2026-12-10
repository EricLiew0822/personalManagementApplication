import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import { useLatestRef } from "../../../hooks/useLatestRef";
import {
  Modal,
  View,
  Pressable,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Keyboard,
  Platform,
  Text as NativeText,
  TextInput as NativeTextInput,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  useAudioRecorder,
  RecordingPresets,
  AudioQuality,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
} from "expo-audio";
import { TaskStep, TaskThemeColors } from "../types/taskTypes";
import {
  useResponsiveLayout,
  useMobileKeyboardInset,
} from "../hooks/responsiveLayout";
import {
  ParsedNLPCompositeTask,
  parseNaturalLanguageTaskWithAI,
  parseVoiceTaskWithAI,
  decomposeSubtasksWithAI,
} from "../engines/taskIntelligence";

const MAX_VOICE_SECONDS = 25;

// Compact 16kHz mono AAC (.m4a on iOS & Android, .webm on Web) for fast, low-cost Gemini audio upload
const VOICE_RECORDING_OPTIONS = {
  ...RecordingPresets.HIGH_QUALITY,
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 32000,
  ios: {
    ...RecordingPresets.HIGH_QUALITY.ios,
    audioQuality: AudioQuality.LOW,
  },
};

async function readAudioUriAsBase64(uri: string): Promise<string> {
  const res = await fetch(uri);
  const blob = await res.blob();
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Couldn't read voice recording"));
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.readAsDataURL(blob);
  });
}

const EXAMPLE_PROMPTS = [
  "Prepare FYP final presentation by Friday 3pm high priority with slides, live demo, and rehearsal",
  "Study for database exam tomorrow afternoon 2 hours p1",
  "Weekly team sync every Monday and Thursday at 10am",
];

const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export type TaskAICaptureSheetProps = {
  visible: boolean;
  themeColors: TaskThemeColors;
  canEditTasks?: boolean;
  onClose: () => void;
  onCreateParsedTask: (parsed: ParsedNLPCompositeTask) => Promise<boolean>;
  onOpenInFullForm: (parsed: ParsedNLPCompositeTask) => void;
};

export default function TaskAICaptureSheet({
  visible,
  themeColors,
  canEditTasks = true,
  onClose,
  onCreateParsedTask,
  onOpenInFullForm,
}: TaskAICaptureSheetProps) {
  const { isMobile, height: windowHeight, insets } = useResponsiveLayout();
  const keyboardInset = useMobileKeyboardInset();
  const scrollViewRef =
    useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const {
    isDarkmode,
    cardSurface,
    subtleSurface,
    borderColor,
    fieldText,
    mutedText,
  } = themeColors;

  const isMobileKeyboardOpen = isMobile && keyboardInset > 0;
  const mobileTopSafeGap = Math.max(16, insets.top + 8);
  const mobileMaxSheetHeight = Math.max(
    240,
    windowHeight - keyboardInset - mobileTopSafeGap - 8
  );

  const [promptText, setPromptText] = useState<string>("");
  const [parsing, setParsing] = useState<boolean>(false);
  const [regeneratingSteps, setRegeneratingSteps] = useState<boolean>(false);
  const [creating, setCreating] = useState<boolean>(false);
  const [parsedTask, setParsedTask] = useState<ParsedNLPCompositeTask | null>(
    null
  );
  const [newStepInput, setNewStepInput] = useState<string>("");

  // Cross-platform Voice Input state (Web Speech API on Web + expo-audio -> Gemini multimodal on Mobile)
  const audioRecorder = useAudioRecorder(VOICE_RECORDING_OPTIONS);
  const [isRecordingVoice, setIsRecordingVoice] = useState<boolean>(false);
  const [voiceSeconds, setVoiceSeconds] = useState<number>(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const webSpeechRecRef = useRef<any>(null);
  const webSpeechTranscriptRef = useRef<string>("");
  const voiceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isRecordingVoiceRef = useLatestRef<boolean>(isRecordingVoice);
  const stopVoiceRef = useRef<(() => Promise<void>) | null>(null);

  const clearVoiceTimer = () => {
    if (voiceTimerRef.current) {
      clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!visible) {
      clearVoiceTimer();
      if (webSpeechRecRef.current) {
        try {
          webSpeechRecRef.current.abort?.();
        } catch {
          // ignore
        }
        webSpeechRecRef.current = null;
      }
      if (audioRecorder.isRecording && Platform.OS !== "web") {
        void audioRecorder.stop().catch(() => {});
        void setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      }
    }
  }, [audioRecorder, visible]);

  // Reset sheet state on open / close (adjusted during render, not in the effect above)
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    setVoiceError(null);
    if (visible) {
      setNewStepInput("");
    } else {
      setIsRecordingVoice(false);
      setVoiceSeconds(0);
    }
  }

  useEffect(() => {
    return () => {
      clearVoiceTimer();
      if (webSpeechRecRef.current) {
        try {
          webSpeechRecRef.current.abort?.();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  const handleParsePrompt = async (overrideText?: string) => {
    const input = (overrideText ?? promptText).trim();
    if (!input) return;
    Keyboard.dismiss();
    setVoiceError(null);
    if (overrideText !== undefined) {
      setPromptText(overrideText);
    }
    setParsing(true);
    try {
      const result = await parseNaturalLanguageTaskWithAI(input);
      setParsedTask(result);
    } finally {
      setParsing(false);
    }
  };

  const startVoiceTimer = () => {
    clearVoiceTimer();
    setVoiceSeconds(0);
    voiceTimerRef.current = setInterval(() => {
      setVoiceSeconds((prev) => {
        const next = prev + 1;
        if (next >= MAX_VOICE_SECONDS) {
          void stopVoiceRef.current?.();
        }
        return next;
      });
    }, 1000);
  };

  const handleStartVoiceCapture = async () => {
    if (parsing || isRecordingVoice) return;
    Keyboard.dismiss();
    setVoiceError(null);

    // 1. Web: Prefer zero-cost browser Web Speech API for live streaming transcription
    if (Platform.OS === "web" && typeof window !== "undefined") {
      const SpeechRecognitionCtor =
        (window as any).SpeechRecognition ||
        (window as any).webkitSpeechRecognition;
      if (SpeechRecognitionCtor) {
        try {
          const rec = new SpeechRecognitionCtor();
          rec.continuous = true;
          rec.interimResults = true;
          rec.lang = "en-US";
          webSpeechTranscriptRef.current = "";

          rec.onresult = (event: any) => {
            let combined = "";
            for (let i = 0; i < event.results.length; i++) {
              combined += event.results[i][0]?.transcript || "";
            }
            webSpeechTranscriptRef.current = combined.trim();
            setPromptText(combined.trim());
          };

          rec.onerror = (event: any) => {
            clearVoiceTimer();
            setIsRecordingVoice(false);
            webSpeechRecRef.current = null;
            if (event?.error && event.error !== "aborted" && event.error !== "no-speech") {
              setVoiceError(`Microphone error: ${event.error}`);
            }
          };

          rec.onend = () => {
            clearVoiceTimer();
            setIsRecordingVoice(false);
            webSpeechRecRef.current = null;
            const finalSpoken = webSpeechTranscriptRef.current.trim();
            if (finalSpoken) {
              void handleParsePrompt(finalSpoken);
            }
          };

          webSpeechRecRef.current = rec;
          rec.start();
          setIsRecordingVoice(true);
          startVoiceTimer();
          return;
        } catch {
          // Fall through to expo-audio recorder
        }
      }
    }

    // 2. Native iOS/Android (Expo Go) or Web fallback via expo-audio -> Gemini multimodal
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setVoiceError(
          "Microphone permission is required for voice task capture."
        );
        return;
      }
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
      });
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      setIsRecordingVoice(true);
      startVoiceTimer();
    } catch (err) {
      clearVoiceTimer();
      setIsRecordingVoice(false);
      setVoiceError(
        err instanceof Error
          ? `Could not start recording: ${err.message}`
          : "Couldn't start voice recording."
      );
    }
  };

  const handleStopVoiceCapture = async () => {
    clearVoiceTimer();

    // Stop Web Speech API if active (onend triggers parse automatically)
    if (webSpeechRecRef.current) {
      try {
        webSpeechRecRef.current.stop?.();
      } catch {
        setIsRecordingVoice(false);
        webSpeechRecRef.current = null;
      }
      return;
    }

    if (!isRecordingVoiceRef.current) return;
    setIsRecordingVoice(false);
    setParsing(true);

    try {
      await audioRecorder.stop();
      await setAudioModeAsync({ allowsRecording: false }).catch(() => {});
      const uri = audioRecorder.uri;
      if (!uri) {
        setVoiceError("No audio file captured. Please try speaking again.");
        return;
      }

      const base64Audio = await readAudioUriAsBase64(uri);
      const mimeType = Platform.OS === "web" ? "audio/webm" : "audio/mp4";
      const result = await parseVoiceTaskWithAI(base64Audio, mimeType);

      if (result.transcript) {
        setPromptText(result.transcript);
      }
      if (result.parsedTask) {
        setParsedTask(result.parsedTask);
        setVoiceError(null);
      } else if (result.error) {
        setVoiceError(result.error);
      }
    } catch (err) {
      setVoiceError(
        err instanceof Error
          ? `Voice processing failed: ${err.message}`
          : "Voice processing failed. Please try again."
      );
    } finally {
      setParsing(false);
    }
  };

  useLayoutEffect(() => {
    stopVoiceRef.current = handleStopVoiceCapture;
  });

  const formatVoiceTimer = (secs: number) =>
    `0:${String(secs).padStart(2, "0")}`;

  const handleRegenerateSubtasks = async () => {
    if (!parsedTask || regeneratingSteps) return;
    setRegeneratingSteps(true);
    try {
      const res = await decomposeSubtasksWithAI(
        parsedTask.taskTitle,
        parsedTask.taskDescription,
        []
      );
      if (res.steps.length > 0) {
        setParsedTask((prev) =>
          prev
            ? {
                ...prev,
                steps: res.steps,
                source: res.source === "ai" ? "ai" : prev.source,
                note: res.note || prev.note,
              }
            : prev
        );
      }
    } finally {
      setRegeneratingSteps(false);
    }
  };

  const handleRemoveStep = (stepId: string) => {
    setParsedTask((prev) =>
      prev
        ? { ...prev, steps: prev.steps.filter((s) => s.id !== stepId) }
        : prev
    );
  };

  const handleAddCustomStep = () => {
    const trimmed = newStepInput.trim();
    if (!trimmed || !parsedTask) return;
    const nextStep: TaskStep = {
      id: `step_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: trimmed.slice(0, 120),
      completed: false,
    };
    setParsedTask((prev) =>
      prev ? { ...prev, steps: [...prev.steps, nextStep] } : prev
    );
    setNewStepInput("");
  };

  const handleConfirmCreate = async () => {
    if (!parsedTask || creating || !canEditTasks) return;
    setCreating(true);
    try {
      const ok = await onCreateParsedTask(parsedTask);
      if (ok) {
        setPromptText("");
        setParsedTask(null);
        setNewStepInput("");
        onClose();
      }
    } finally {
      setCreating(false);
    }
  };

  const handleEditFullForm = () => {
    if (!parsedTask) return;
    const snapshot = parsedTask;
    onClose();
    onOpenInFullForm(snapshot);
  };

  if (!visible) return null;

  const formatRecurrenceSummary = (p: ParsedNLPCompositeTask): string => {
    if (p.recurrence === "None") return "";
    if (p.recurrence === "Weekly" && p.recurrenceDays.length > 0) {
      return `Weekly (${p.recurrenceDays
        .map((d) => WEEKDAY_SHORT[d] || "")
        .filter(Boolean)
        .join(", ")})`;
    }
    return p.recurrence;
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType={isMobile ? "slide" : "fade"}
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.backdrop,
          isMobile
            ? [
                styles.backdropMobile,
                {
                  paddingBottom: keyboardInset,
                  paddingTop: mobileTopSafeGap,
                },
              ]
            : styles.backdropDesktop,
        ]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => {
            if (isMobileKeyboardOpen) {
              Keyboard.dismiss();
            } else {
              onClose();
            }
          }}
        />
        <View
          style={[
            styles.sheetContainer,
            isMobile
              ? [
                  styles.sheetMobile,
                  {
                    maxHeight: mobileMaxSheetHeight,
                    paddingBottom: isMobileKeyboardOpen
                      ? 10
                      : Math.max(16, insets.bottom + 12),
                  },
                ]
              : styles.sheetDesktop,
            { backgroundColor: cardSurface, borderColor },
          ]}
        >
          {/* Header */}
          <View style={[styles.headerRow, { borderBottomColor: borderColor }]}>
            <View style={{ flex: 1, marginRight: 10 }}>
              <View style={styles.titleLine}>
                <Ionicons
                  name="chatbubbles-outline"
                  size={17}
                  color="#E75246"
                  style={{ marginRight: 6 }}
                />
                <NativeText
                  style={{ color: fieldText, fontSize: 16, fontWeight: "700" }}
                >
                  AI Task Capture &amp; Subtasks
                </NativeText>
              </View>
              {!isMobileKeyboardOpen ? (
                <NativeText
                  style={{ color: mutedText, fontSize: 11.5, marginTop: 2 }}
                >
                  Describe your task in plain language to extract fields &amp;
                  subtasks
                </NativeText>
              ) : null}
            </View>

            {isMobileKeyboardOpen ? (
              <Pressable
                onPress={() => Keyboard.dismiss()}
                hitSlop={8}
                style={[
                  styles.doneKeyboardBtn,
                  { backgroundColor: subtleSurface, borderColor },
                ]}
              >
                <NativeText
                  style={{ color: "#E75246", fontSize: 12, fontWeight: "700" }}
                >
                  Done
                </NativeText>
              </Pressable>
            ) : null}

            <Pressable
              onPress={() => {
                Keyboard.dismiss();
                onClose();
              }}
              hitSlop={8}
              style={[styles.closeBtn, { backgroundColor: subtleSurface }]}
            >
              <Ionicons name="close" size={18} color={mutedText} />
            </Pressable>
          </View>

          <ScrollView
            ref={scrollViewRef}
            style={styles.bodyScroll}
            contentContainerStyle={styles.bodyScrollContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={
              Platform.OS === "ios" ? "interactive" : "on-drag"
            }
            showsVerticalScrollIndicator={true}
          >
            {/* Prompt Input Box + Voice Mic Trigger */}
            <View style={styles.promptLabelRow}>
              <NativeText
                style={[
                  styles.sectionLabel,
                  { color: mutedText, marginBottom: 0 },
                ]}
              >
                NATURAL LANGUAGE PROMPT
              </NativeText>

              <Pressable
                disabled={parsing}
                onPress={() => {
                  if (isRecordingVoice) {
                    void handleStopVoiceCapture();
                  } else {
                    void handleStartVoiceCapture();
                  }
                }}
                style={[
                  styles.voicePillBtn,
                  {
                    backgroundColor: isRecordingVoice
                      ? "rgba(220, 76, 62, 0.16)"
                      : isDarkmode
                      ? "rgba(231, 82, 70, 0.16)"
                      : "rgba(231, 82, 70, 0.10)",
                    borderColor: isRecordingVoice ? "#DC4C3E" : "#E75246",
                    opacity: parsing ? 0.5 : 1,
                  },
                ]}
              >
                <Ionicons
                  name={isRecordingVoice ? "stop-circle" : "mic-outline"}
                  size={14}
                  color={isRecordingVoice ? "#DC4C3E" : "#E75246"}
                  style={{ marginRight: 5 }}
                />
                <NativeText
                  style={{
                    color: isRecordingVoice ? "#DC4C3E" : "#E75246",
                    fontSize: 12,
                    fontWeight: "700",
                  }}
                >
                  {isRecordingVoice
                    ? `Stop (${formatVoiceTimer(voiceSeconds)})`
                    : "Voice"}
                </NativeText>
              </Pressable>
            </View>

            {isRecordingVoice ? (
              <View
                style={[
                  styles.voiceStatusBanner,
                  {
                    backgroundColor: "rgba(220, 76, 62, 0.12)",
                    borderColor: "rgba(220, 76, 62, 0.35)",
                  },
                ]}
              >
                <Ionicons
                  name="radio-button-on"
                  size={13}
                  color="#DC4C3E"
                  style={{ marginRight: 6 }}
                />
                <NativeText
                  style={{
                    color: "#DC4C3E",
                    fontSize: 12,
                    fontWeight: "600",
                    flex: 1,
                  }}
                >
                  Listening... Speak your task, deadline &amp; steps, then tap
                  Stop.
                </NativeText>
              </View>
            ) : null}

            {voiceError ? (
              <View
                style={[
                  styles.voiceStatusBanner,
                  {
                    backgroundColor: "rgba(240, 136, 62, 0.14)",
                    borderColor: "rgba(240, 136, 62, 0.35)",
                  },
                ]}
              >
                <Ionicons
                  name="alert-circle-outline"
                  size={14}
                  color="#F0883E"
                  style={{ marginRight: 6 }}
                />
                <NativeText
                  style={{
                    color: isDarkmode ? "#FDBA74" : "#B45309",
                    fontSize: 11.5,
                    flex: 1,
                  }}
                >
                  {voiceError}
                </NativeText>
              </View>
            ) : null}

            <NativeTextInput
              value={promptText}
              onChangeText={setPromptText}
              placeholder='e.g. "Finish report by Friday 3pm high priority with diagrams and proofreading"'
              placeholderTextColor={mutedText}
              multiline
              numberOfLines={isMobileKeyboardOpen ? 2 : 3}
              style={[
                styles.promptInput,
                isMobileKeyboardOpen && { minHeight: 58, maxHeight: 96 },
                {
                  color: fieldText,
                  backgroundColor: subtleSurface,
                  borderColor: isRecordingVoice ? "#DC4C3E" : borderColor,
                },
                Platform.OS === "web" ? ({ outlineStyle: "none" } as any) : null,
              ]}
            />

            {/* Quick Example Chips (hidden while mobile keyboard is up so prompt + Parse stay fully visible) */}
            {!isMobileKeyboardOpen ? (
              <View style={styles.examplesWrap}>
                {EXAMPLE_PROMPTS.map((ex, idx) => (
                  <Pressable
                    key={`ex-${idx}`}
                    onPress={() => void handleParsePrompt(ex)}
                    disabled={parsing}
                    style={[
                      styles.exampleChip,
                      { backgroundColor: subtleSurface, borderColor },
                    ]}
                  >
                    <Ionicons
                      name="flash-outline"
                      size={11}
                      color="#E75246"
                      style={{ marginRight: 4 }}
                    />
                    <NativeText
                      numberOfLines={1}
                      style={{ color: mutedText, fontSize: 11, flexShrink: 1 }}
                    >
                      {ex}
                    </NativeText>
                  </Pressable>
                ))}
              </View>
            ) : null}

            {/* Primary Parse Trigger Button */}
            <Pressable
              onPress={() => void handleParsePrompt()}
              disabled={parsing || !promptText.trim()}
              style={[
                styles.parseBtn,
                {
                  opacity: parsing || !promptText.trim() ? 0.55 : 1,
                },
              ]}
            >
              {parsing ? (
                <ActivityIndicator
                  size="small"
                  color="#FFFFFF"
                  style={{ marginRight: 8 }}
                />
              ) : (
                <Ionicons
                  name="sparkles"
                  size={15}
                  color="#FFFFFF"
                  style={{ marginRight: 6 }}
                />
              )}
              <NativeText
                style={{ color: "#FFFFFF", fontSize: 13.5, fontWeight: "700" }}
              >
                {parsing
                  ? "Parsing & breaking down..."
                  : parsedTask
                  ? "Re-parse prompt"
                  : "Parse & break down"}
              </NativeText>
            </Pressable>

            {/* Structured Preview Card */}
            {parsedTask ? (
              <View
                style={[
                  styles.previewCard,
                  { backgroundColor: subtleSurface, borderColor },
                ]}
              >
                {/* Engine Source Badge + Status Note */}
                <View style={styles.previewSourceRow}>
                  <View
                    style={[
                      styles.sourceBadge,
                      {
                        backgroundColor:
                          parsedTask.source === "ai"
                            ? "rgba(231, 82, 70, 0.16)"
                            : isDarkmode
                            ? "rgba(148, 163, 184, 0.16)"
                            : "rgba(100, 116, 139, 0.12)",
                      },
                    ]}
                  >
                    <Ionicons
                      name={
                        parsedTask.source === "ai"
                          ? "cloud-done-outline"
                          : "hardware-chip-outline"
                      }
                      size={12}
                      color={parsedTask.source === "ai" ? "#E75246" : mutedText}
                      style={{ marginRight: 4 }}
                    />
                    <NativeText
                      style={{
                        color:
                          parsedTask.source === "ai" ? "#E75246" : mutedText,
                        fontSize: 11,
                        fontWeight: "700",
                      }}
                    >
                      {parsedTask.source === "ai"
                        ? "Gemini AI parsed"
                        : "On-device NLP fallback"}
                    </NativeText>
                  </View>
                </View>

                {parsedTask.note ? (
                  <NativeText
                    style={{
                      color: mutedText,
                      fontSize: 11.5,
                      marginBottom: 10,
                    }}
                  >
                    {parsedTask.note}
                  </NativeText>
                ) : null}

                {/* Editable Extracted Title */}
                <NativeText style={[styles.miniLabel, { color: mutedText }]}>
                  TASK TITLE
                </NativeText>
                <NativeTextInput
                  value={parsedTask.taskTitle}
                  onChangeText={(nextTitle) =>
                    setParsedTask((prev) =>
                      prev ? { ...prev, taskTitle: nextTitle } : prev
                    )
                  }
                  style={[
                    styles.previewTitleInput,
                    {
                      color: fieldText,
                      backgroundColor: cardSurface,
                      borderColor,
                    },
                    Platform.OS === "web"
                      ? ({ outlineStyle: "none" } as any)
                      : null,
                  ]}
                />

                {/* Extracted Metadata Pills */}
                <View style={styles.metaPillsWrap}>
                  <View
                    style={[
                      styles.metaPill,
                      { backgroundColor: cardSurface, borderColor },
                    ]}
                  >
                    <Ionicons
                      name="flag-outline"
                      size={12}
                      color={
                        parsedTask.priority === "Urgent" ||
                        parsedTask.priority === "High"
                          ? "#DC4C3E"
                          : "#F0883E"
                      }
                      style={{ marginRight: 4 }}
                    />
                    <NativeText
                      style={{
                        color: fieldText,
                        fontSize: 11.5,
                        fontWeight: "600",
                      }}
                    >
                      {parsedTask.priority}
                    </NativeText>
                  </View>

                  <View
                    style={[
                      styles.metaPill,
                      { backgroundColor: cardSurface, borderColor },
                    ]}
                  >
                    <Ionicons
                      name="time-outline"
                      size={12}
                      color="#E75246"
                      style={{ marginRight: 4 }}
                    />
                    <NativeText
                      style={{
                        color: fieldText,
                        fontSize: 11.5,
                        fontWeight: "600",
                      }}
                    >
                      {parsedTask.effort} · {parsedTask.estimatedMinutes}m
                    </NativeText>
                  </View>

                  {parsedTask.category ? (
                    <View
                      style={[
                        styles.metaPill,
                        { backgroundColor: cardSurface, borderColor },
                      ]}
                    >
                      <Ionicons
                        name="pricetag-outline"
                        size={12}
                        color="#10B981"
                        style={{ marginRight: 4 }}
                      />
                      <NativeText
                        style={{
                          color: fieldText,
                          fontSize: 11.5,
                          fontWeight: "600",
                        }}
                      >
                        {parsedTask.category}
                      </NativeText>
                    </View>
                  ) : null}

                  {parsedTask.dueDate ? (
                    <View
                      style={[
                        styles.metaPill,
                        { backgroundColor: cardSurface, borderColor },
                      ]}
                    >
                      <Ionicons
                        name="calendar-outline"
                        size={12}
                        color="#E75246"
                        style={{ marginRight: 4 }}
                      />
                      <NativeText
                        style={{
                          color: fieldText,
                          fontSize: 11.5,
                          fontWeight: "600",
                        }}
                      >
                        {parsedTask.dueDate}
                        {parsedTask.dueTime ? ` · ${parsedTask.dueTime}` : ""}
                      </NativeText>
                    </View>
                  ) : null}

                  {formatRecurrenceSummary(parsedTask) ? (
                    <View
                      style={[
                        styles.metaPill,
                        { backgroundColor: cardSurface, borderColor },
                      ]}
                    >
                      <Ionicons
                        name="repeat-outline"
                        size={12}
                        color="#8B5CF6"
                        style={{ marginRight: 4 }}
                      />
                      <NativeText
                        style={{
                          color: fieldText,
                          fontSize: 11.5,
                          fontWeight: "600",
                        }}
                      >
                        {formatRecurrenceSummary(parsedTask)}
                      </NativeText>
                    </View>
                  ) : null}
                </View>

                {/* Generated Subtasks List */}
                <View style={styles.stepsHeaderRow}>
                  <NativeText style={[styles.miniLabel, { color: mutedText }]}>
                    DECOMPOSED SUBTASKS ({parsedTask.steps.length})
                  </NativeText>
                  <Pressable
                    onPress={() => void handleRegenerateSubtasks()}
                    disabled={regeneratingSteps}
                    style={styles.regenStepsBtn}
                  >
                    {regeneratingSteps ? (
                      <ActivityIndicator
                        size="small"
                        color="#E75246"
                        style={{ marginRight: 4 }}
                      />
                    ) : (
                      <Ionicons
                        name="refresh-outline"
                        size={13}
                        color="#E75246"
                        style={{ marginRight: 4 }}
                      />
                    )}
                    <NativeText
                      style={{
                        color: "#E75246",
                        fontSize: 11.5,
                        fontWeight: "700",
                      }}
                    >
                      {regeneratingSteps ? "Generating..." : "Regenerate"}
                    </NativeText>
                  </Pressable>
                </View>

                <View style={styles.stepsList}>
                  {parsedTask.steps.map((step, idx) => (
                    <View
                      key={step.id}
                      style={[
                        styles.stepRow,
                        { backgroundColor: cardSurface, borderColor },
                      ]}
                    >
                      <NativeText
                        style={{
                          color: mutedText,
                          fontSize: 11.5,
                          fontWeight: "700",
                          marginRight: 8,
                        }}
                      >
                        {idx + 1}.
                      </NativeText>
                      <NativeText
                        style={{
                          color: fieldText,
                          fontSize: 12.5,
                          flex: 1,
                          marginRight: 8,
                        }}
                      >
                        {step.title}
                      </NativeText>
                      <Pressable
                        onPress={() => handleRemoveStep(step.id)}
                        hitSlop={8}
                      >
                        <Ionicons
                          name="close-circle-outline"
                          size={16}
                          color={mutedText}
                        />
                      </Pressable>
                    </View>
                  ))}
                </View>

                {/* Inline Add Custom Subtask */}
                <View style={styles.addStepRow}>
                  <NativeTextInput
                    value={newStepInput}
                    onChangeText={setNewStepInput}
                    onSubmitEditing={handleAddCustomStep}
                    onFocus={() => {
                      if (isMobile) {
                        setTimeout(() => {
                          scrollViewRef.current?.scrollToEnd({ animated: true });
                        }, 120);
                      }
                    }}
                    placeholder="Add another subtask..."
                    placeholderTextColor={mutedText}
                    style={[
                      styles.addStepInput,
                      {
                        color: fieldText,
                        backgroundColor: cardSurface,
                        borderColor,
                      },
                      Platform.OS === "web"
                        ? ({ outlineStyle: "none" } as any)
                        : null,
                    ]}
                  />
                  <Pressable
                    onPress={handleAddCustomStep}
                    disabled={!newStepInput.trim()}
                    style={[
                      styles.addStepBtn,
                      {
                        backgroundColor: cardSurface,
                        borderColor,
                        opacity: newStepInput.trim() ? 1 : 0.45,
                      },
                    ]}
                  >
                    <Ionicons name="add" size={16} color={fieldText} />
                  </Pressable>
                </View>

                {/* Footer Actions: Edit in Full Form + Create Task */}
                <View style={styles.footerActionsRow}>
                  <Pressable
                    onPress={handleEditFullForm}
                    style={[
                      styles.secondaryActionBtn,
                      { backgroundColor: cardSurface, borderColor },
                    ]}
                  >
                    <Ionicons
                      name="create-outline"
                      size={14}
                      color={fieldText}
                      style={{ marginRight: 5 }}
                    />
                    <NativeText
                      style={{
                        color: fieldText,
                        fontSize: 12.5,
                        fontWeight: "600",
                      }}
                    >
                      Edit in Form
                    </NativeText>
                  </Pressable>

                  <Pressable
                    onPress={() => void handleConfirmCreate()}
                    disabled={
                      creating || !canEditTasks || !parsedTask.taskTitle.trim()
                    }
                    style={[
                      styles.primaryCreateBtn,
                      {
                        opacity:
                          creating ||
                          !canEditTasks ||
                          !parsedTask.taskTitle.trim()
                            ? 0.55
                            : 1,
                      },
                    ]}
                  >
                    {creating ? (
                      <ActivityIndicator
                        size="small"
                        color="#FFFFFF"
                        style={{ marginRight: 6 }}
                      />
                    ) : (
                      <Ionicons
                        name="checkmark-circle-outline"
                        size={15}
                        color="#FFFFFF"
                        style={{ marginRight: 5 }}
                      />
                    )}
                    <NativeText
                      style={{
                        color: "#FFFFFF",
                        fontSize: 12.5,
                        fontWeight: "700",
                      }}
                    >
                      {creating ? "Creating..." : "Create task"}
                    </NativeText>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0, 0, 0, 0.55)",
  },
  backdropMobile: {
    justifyContent: "flex-end",
  },
  backdropDesktop: {
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  sheetContainer: {
    borderWidth: 1,
    overflow: "hidden",
    maxHeight: "88%",
  },
  sheetMobile: {
    width: "100%",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderBottomWidth: 0,
  },
  sheetDesktop: {
    width: "100%",
    maxWidth: 620,
    borderRadius: 16,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  titleLine: {
    flexDirection: "row",
    alignItems: "center",
  },
  doneKeyboardBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    marginRight: 8,
  },
  closeBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
  },
  bodyScroll: {
    flexGrow: 0,
  },
  bodyScrollContent: {
    padding: 16,
    paddingBottom: 24,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.6,
    marginBottom: 6,
  },
  promptLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  voicePillBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  voiceStatusBanner: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginBottom: 8,
  },
  promptInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
    minHeight: 74,
    textAlignVertical: "top",
  },
  examplesWrap: {
    marginTop: 8,
    gap: 6,
  },
  exampleChip: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  parseBtn: {
    marginTop: 12,
    backgroundColor: "#E75246",
    borderRadius: 10,
    paddingVertical: 11,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
  },
  previewCard: {
    marginTop: 16,
    borderRadius: 12,
    borderWidth: 1,
    padding: 13,
  },
  previewSourceRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 6,
  },
  sourceBadge: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  miniLabel: {
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.5,
    marginBottom: 5,
  },
  previewTitleInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    fontWeight: "700",
    marginBottom: 10,
  },
  metaPillsWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 12,
  },
  metaPill: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  stepsHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 6,
  },
  regenStepsBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 2,
    paddingHorizontal: 4,
  },
  stepsList: {
    gap: 6,
  },
  stepRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  addStepRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 8,
  },
  addStepInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12.5,
  },
  addStepBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  footerActionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 14,
  },
  secondaryActionBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderRadius: 9,
    paddingVertical: 10,
  },
  primaryCreateBtn: {
    flex: 1.3,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#10B981",
    borderRadius: 9,
    paddingVertical: 10,
  },
});
