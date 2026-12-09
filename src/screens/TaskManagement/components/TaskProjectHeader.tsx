import React, { useState, useEffect, useCallback, useRef } from "react";
import { useCollapseOnScroll } from "../../../components/navBarCollapse";
import {
  View,
  Pressable,
  StyleSheet,
  Platform,
  Modal,
  ScrollView,
  Share,
  useWindowDimensions,
  Text as NativeText,
  TextInput as NativeTextInput,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { showTaskMessage } from "../views/TaskListView";
import { useResponsiveLayout } from "../hooks/responsiveLayout";
import { useAppPreferences } from "../../../provider/AppPreferencesProvider";
import { sendProjectInvitation } from "../data/projectInvitations";
import type {
  TaskItem,
  TaskThemeColors,
  ProjectAccessScope,
  ProjectMemberRole,
  ProjectMemberItem,
  ExtraProjectItem,
  ProjectSettingsState,
} from "../types/taskTypes";
import { auth, db } from "../../../config/firebase";

export type {
  ProjectAccessScope,
  ProjectMemberRole,
  ProjectMemberItem,
  ExtraProjectItem,
  ProjectSettingsState,
};

export const DEFAULT_PROJECT_SETTINGS: ProjectSettingsState = {
  projectName: "Personal to-dos",
  projectDescription:
    "Track your personal priorities, upcoming deadlines, and shared collaboration tasks in one workspace.",
  isFavorite: false,
  accessScope: "workspace",
  notifyOnTaskAdd: false,
  collaboratorRole: "Editor",
  workspaceRole: "Editor",
  ownerRole: "Project admin",
  members: [],
  extraProjects: [],
  readInboxIds: [],
  inboxClearedBeforeMs: 0,
  notificationsEnabled: false,
};

const NON_ADMIN_ROLE_OPTIONS: ProjectMemberRole[] = [
  "Editor",
  "Commenter",
  "Viewer",
];

const ROLE_DESCRIPTIONS: Record<ProjectMemberRole, string> = {
  "Project admin": "Full access to tasks, members & project settings.",
  Editor: "Can create, edit, complete, delete & comment on tasks.",
  Commenter: "Can view tasks & post comments only.",
  Viewer: "View-only access. Cannot edit tasks or comment.",
};

const VIEW_TABS: { key: string; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "list", label: "List" },
  { key: "board", label: "Board" },
  { key: "schedule", label: "Timeline" },
  { key: "calendar", label: "Calendar" },
  { key: "dashboard", label: "Dashboard" },
];

type AnchorRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export function getUserInitials(name?: string | null, email?: string | null) {
  const cleanName = (name ?? "").trim();
  if (cleanName) {
    const parts = cleanName.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return cleanName.slice(0, 2).toUpperCase();
  }
  const cleanEmail = (email ?? "").trim();
  if (cleanEmail) {
    return cleanEmail.slice(0, 2).toUpperCase();
  }
  return "ME";
}

function getCurrentUserIdentity() {
  try {
    const user = auth.currentUser;
    const email = user?.email ?? "user@workspace.local";
    const name =
      user?.displayName?.trim() ||
      (user?.email ? user.email.split("@")[0] : "My account");
    return {
      uid: user?.uid ?? "guest",
      name,
      email,
      initials: getUserInitials(user?.displayName, user?.email),
    };
  } catch {
    return {
      uid: "guest",
      name: "My account",
      email: "user@workspace.local",
      initials: "ME",
    };
  }
}

function buildProjectShareLink(projectName: string, uid: string): string {
  const slug = encodeURIComponent(projectName.trim() || "Personal to-dos");
  if (
    Platform.OS === "web" &&
    typeof window !== "undefined" &&
    window.location?.origin
  ) {
    return `${window.location.origin}${window.location.pathname || "/"}?project=${slug}`;
  }
  return `https://app.myminiproject.local/projects/${encodeURIComponent(uid)}?name=${slug}`;
}

async function copyTextCrossPlatform(
  text: string,
  title: string
): Promise<boolean> {
  if (Platform.OS === "web" && typeof navigator !== "undefined") {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback below
    }
    try {
      if (typeof document !== "undefined") {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
        return true;
      }
    } catch {
      return false;
    }
  }
  try {
    await Share.share({ message: text, title });
    return true;
  } catch {
    return false;
  }
}

export type ProjectOwnerInfo = {
  uid: string;
  name: string;
  email: string;
};

type ShareProjectModalProps = {
  projectId?: string;
  projectIconColor?: string;
  projectSettings: ProjectSettingsState;
  themeColors: TaskThemeColors;
  autoFocusInvite?: boolean;
  canManageProject?: boolean;
  currentUserRole?: ProjectMemberRole;
  projectOwner?: ProjectOwnerInfo;
  onUpdateSettings: (patch: Partial<ProjectSettingsState>) => void;
  onClose: () => void;
};

export function ShareProjectModal({
  projectId = "personal_todos",
  projectIconColor = "#89A8F6",
  projectSettings,
  themeColors,
  autoFocusInvite = false,
  canManageProject = true,
  currentUserRole = "Project admin",
  projectOwner,
  onUpdateSettings,
  onClose,
}: ShareProjectModalProps) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const {
    isDarkmode,
    cardSurface,
    subtleSurface,
    borderColor,
    fieldText,
    mutedText,
  } = themeColors;

  const signedInOwner = getCurrentUserIdentity();
  const owner = projectOwner
    ? {
        uid: projectOwner.uid,
        name: projectOwner.name || projectOwner.email.split("@")[0] || "Owner",
        email: projectOwner.email,
        initials: getUserInitials(projectOwner.name, projectOwner.email),
      }
    : signedInOwner;

  const [inviteQuery, setInviteQuery] = useState<string>("");
  const [inviteFocused, setInviteFocused] = useState<boolean>(autoFocusInvite);
  const [inviteRole, setInviteRole] = useState<ProjectMemberRole>("Editor");
  const [inviting, setInviting] = useState<boolean>(false);
  const [inviteFeedback, setInviteFeedback] = useState<{
    kind: "error" | "success";
    text: string;
  } | null>(null);
  const [activeDropdown, setActiveDropdown] = useState<{
    key: string;
    rect: AnchorRect;
  } | null>(null);
  const dropdownTriggerRefs = useRef<
    Record<string, React.ComponentRef<typeof View> | null>
  >({});
  const [showNotifPanel, setShowNotifPanel] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [pendingRoleChange, setPendingRoleChange] = useState<
    | {
        kind: "role";
        member: ProjectMemberItem;
        nextRole: ProjectMemberRole;
      }
    | {
        kind: "remove";
        member: ProjectMemberItem;
      }
    | null
  >(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleConfirmRoleChange = useCallback(() => {
    if (!pendingRoleChange) return;
    if (pendingRoleChange.kind === "role") {
      onUpdateSettings({
        members: projectSettings.members.map((m) =>
          m.id === pendingRoleChange.member.id
            ? { ...m, role: pendingRoleChange.nextRole }
            : m
        ),
      });
    } else {
      onUpdateSettings({
        members: projectSettings.members.filter(
          (m) => m.id !== pendingRoleChange.member.id
        ),
      });
    }
    setPendingRoleChange(null);
  }, [onUpdateSettings, pendingRoleChange, projectSettings.members]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (pendingRoleChange) {
          setPendingRoleChange(null);
        } else if (activeDropdown) {
          setActiveDropdown(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeDropdown, onClose, pendingRoleChange]);

  const openAnchoredDropdown = useCallback(
    (key: string) => {
      if (!canManageProject) return;
      if (activeDropdown?.key === key) {
        setActiveDropdown(null);
        return;
      }
      const node = dropdownTriggerRefs.current[key];
      if (node && typeof node.measureInWindow === "function") {
        node.measureInWindow(
          (x: number, y: number, width: number, height: number) => {
            setActiveDropdown({
              key,
              rect:
                width > 0 || height > 0
                  ? { x, y, width, height }
                  : {
                      x: Math.round(windowWidth / 2 - 80),
                      y: Math.round(windowHeight / 2 - 60),
                      width: 160,
                      height: 32,
                    },
            });
          }
        );
      } else {
        setActiveDropdown({
          key,
          rect: {
            x: Math.round(windowWidth / 2 - 80),
            y: Math.round(windowHeight / 2 - 60),
            width: 160,
            height: 32,
          },
        });
      }
    },
    [activeDropdown?.key, canManageProject, windowHeight, windowWidth]
  );

  const handleInviteMember = useCallback(async () => {
    if (!canManageProject) return;
    const raw = inviteQuery.trim();
    if (!raw || inviting) return;

    setInviting(true);
    setInviteFeedback(null);
    try {
      const result = await sendProjectInvitation(db, {
        targetEmail: raw,
        role: inviteRole,
        projectId,
        projectName: projectSettings.projectName || "Personal to-dos",
        projectDescription: projectSettings.projectDescription || "",
        projectIconColor,
        ownerUid: owner.uid,
        ownerName: owner.name,
        ownerEmail: owner.email,
        existingMembers: projectSettings.members,
      });

      if (!result.ok) {
        setInviteFeedback({ kind: "error", text: result.error });
        showTaskMessage("Couldn't invite user", result.error);
        return;
      }

      onUpdateSettings({
        members: [...projectSettings.members, result.member],
      });
      setInviteQuery("");
      setActiveDropdown(null);
      setInviteFeedback({
        kind: "success",
        text: `Invitation sent to ${result.invitation.receiverEmail} via Inbox notification.`,
      });
    } catch (error) {
      const msg =
        error instanceof Error
          ? error.message
          : "Couldn't send project invitation.";
      setInviteFeedback({ kind: "error", text: msg });
      showTaskMessage("Invite failed", msg);
    } finally {
      setInviting(false);
    }
  }, [
    canManageProject,
    inviteQuery,
    inviteRole,
    inviting,
    onUpdateSettings,
    owner.email,
    owner.name,
    owner.uid,
    projectIconColor,
    projectId,
    projectSettings.members,
    projectSettings.projectDescription,
    projectSettings.projectName,
  ]);

  const handleCopyProjectLink = useCallback(async () => {
    const url = buildProjectShareLink(projectSettings.projectName, owner.uid);
    const ok = await copyTextCrossPlatform(
      url,
      `Share ${projectSettings.projectName}`
    );
    if (ok) {
      setCopiedLink(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedLink(false), 2200);
    } else {
      showTaskMessage("Project link", url);
    }
  }, [owner.uid, projectSettings.projectName]);

  const totalPeopleCount = 1 + projectSettings.members.length;
  const modalWidth = Math.min(480, Math.max(300, windowWidth - 28));
  const modalMaxHeight = Math.max(360, windowHeight - 48);
  const canInvite = inviteQuery.trim().length > 0;
  const dropdownSurface = isDarkmode ? "#252934" : "#FFFFFF";
  const accentBlue = "#E75246";

  const activeDropdownMember = activeDropdown?.key.startsWith("member-")
    ? projectSettings.members.find(
        (m) => `member-${m.id}` === activeDropdown.key
      ) ?? null
    : null;

  const activeDropdownLayout = activeDropdown
    ? (() => {
        const isAccess = activeDropdown.key === "accessScope";
        const width = isAccess
          ? Math.max(220, Math.min(activeDropdown.rect.width, modalWidth - 40))
          : Math.min(244, windowWidth - 24);
        const estHeight = isAccess
          ? 136
          : activeDropdown.key.startsWith("member-")
          ? 244
          : 196;
        const left = isAccess
          ? Math.max(
              12,
              Math.min(activeDropdown.rect.x, windowWidth - width - 12)
            )
          : Math.max(
              12,
              Math.min(
                activeDropdown.rect.x + activeDropdown.rect.width - width,
                windowWidth - width - 12
              )
            );
        const belowTop =
          activeDropdown.rect.y + activeDropdown.rect.height + 4;
        const top =
          belowTop + estHeight <= windowHeight - 12
            ? belowTop
            : Math.max(12, activeDropdown.rect.y - estHeight - 4);
        return { left, top, width };
      })()
    : null;

  return (
    <Modal
      transparent
      statusBarTranslucent
      visible
      animationType="fade"
      onRequestClose={() => {
        if (activeDropdown) {
          setActiveDropdown(null);
        } else {
          onClose();
        }
      }}
    >
      <View style={styles.shareModalRoot}>
        <Pressable
          accessibilityLabel="Close share dialog"
          onPress={() => {
            setActiveDropdown(null);
            onClose();
          }}
          style={styles.shareModalBackdrop}
        />

        <View
          style={[
            styles.shareModalCard,
            {
              width: modalWidth,
              maxHeight: modalMaxHeight,
              backgroundColor: cardSurface,
              borderColor,
            },
          ]}
        >
          {/* Header: Share <projectName> */}
          <View
            style={[
              styles.shareModalHeader,
              { borderBottomColor: isDarkmode ? "#2C313E" : "#EFEFEF" },
            ]}
          >
            <NativeText
              numberOfLines={1}
              style={{
                flex: 1,
                color: fieldText,
                fontSize: 17,
                fontWeight: "600",
                marginRight: 12,
              }}
            >
              Share {projectSettings.projectName}
            </NativeText>
            <View style={styles.shareModalHeaderActions}>
              {canManageProject ? (
                <Pressable
                  accessibilityLabel="Notification preferences"
                  onPress={() => setShowNotifPanel((prev) => !prev)}
                  style={({ pressed }) => [
                    styles.shareModalIconBtn,
                    (pressed || showNotifPanel) && {
                      backgroundColor: subtleSurface,
                    },
                  ]}
                >
                  <Ionicons
                    name="options-outline"
                    size={17}
                    color={showNotifPanel ? accentBlue : mutedText}
                  />
                </Pressable>
              ) : null}
              <Pressable
                accessibilityLabel="Close share modal"
                onPress={onClose}
                style={({ pressed }) => [
                  styles.shareModalIconBtn,
                  pressed && { backgroundColor: subtleSurface },
                ]}
              >
                <Ionicons name="close" size={19} color={mutedText} />
              </Pressable>
            </View>
          </View>

          <ScrollView
            style={styles.shareModalBodyScroll}
            contentContainerStyle={styles.shareModalBodyContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* 1. Invite with email (Project admin / owner only) */}
            {canManageProject ? (
            <View>
              <NativeText
                style={{
                  color: fieldText,
                  fontSize: 12.5,
                  fontWeight: "600",
                  marginBottom: 8,
                }}
              >
                Invite with email
              </NativeText>

              <View style={styles.shareInviteRow}>
                <View
                  style={[
                    styles.shareInviteInputBox,
                    {
                      backgroundColor: isDarkmode ? "#1A1D24" : "#FFFFFF",
                      borderColor: inviteFocused ? accentBlue : borderColor,
                      borderWidth: inviteFocused ? 1.5 : 1,
                    },
                  ]}
                >
                  <NativeTextInput
                    autoFocus={autoFocusInvite}
                    value={inviteQuery}
                    onChangeText={(val) => {
                      setInviteQuery(val);
                      if (inviteFeedback) setInviteFeedback(null);
                    }}
                    onFocus={() => setInviteFocused(true)}
                    onBlur={() => setInviteFocused(false)}
                    onSubmitEditing={() => void handleInviteMember()}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    placeholder="Enter registered user's email"
                    placeholderTextColor={mutedText}
                    style={[
                      styles.shareInviteTextInput,
                      { color: fieldText },
                      Platform.OS === "web"
                        ? ({ outlineStyle: "none" } as any)
                        : null,
                    ]}
                  />

                  <View
                    ref={(node) => {
                      dropdownTriggerRefs.current.inviteRole = node;
                    }}
                    collapsable={false}
                  >
                    <Pressable
                      onPress={() => openAnchoredDropdown("inviteRole")}
                      style={styles.shareInlineRoleBtn}
                    >
                      <NativeText
                        style={{
                          color: mutedText,
                          fontSize: 12,
                          fontWeight: "500",
                          marginRight: 3,
                        }}
                      >
                        {inviteRole}
                      </NativeText>
                      <Ionicons
                        name="chevron-down"
                        size={12}
                        color={mutedText}
                      />
                    </Pressable>
                  </View>
                </View>

                <Pressable
                  disabled={!canInvite || inviting}
                  onPress={() => void handleInviteMember()}
                  style={({ pressed }) => [
                    styles.shareInviteSubmitBtn,
                    {
                      backgroundColor:
                        canInvite && !inviting
                          ? accentBlue
                          : isDarkmode
                          ? "#242834"
                          : "#F8FAFC",
                      borderColor:
                        canInvite && !inviting ? accentBlue : borderColor,
                      opacity: pressed && canInvite && !inviting ? 0.85 : 1,
                    },
                  ]}
                >
                  <NativeText
                    style={{
                      color: canInvite && !inviting ? "#FFFFFF" : mutedText,
                      fontSize: 12.5,
                      fontWeight: "600",
                    }}
                  >
                    {inviting ? "Sending..." : "Invite"}
                  </NativeText>
                </Pressable>
              </View>

              {inviteFeedback ? (
                <NativeText
                  style={{
                    color:
                      inviteFeedback.kind === "error" ? "#EF4444" : "#22C55E",
                    fontSize: 12,
                    marginTop: 6,
                    fontWeight: "500",
                  }}
                >
                  {inviteFeedback.text}
                </NativeText>
              ) : null}

              {/* Notify checkbox */}
              <Pressable
                onPress={() =>
                  onUpdateSettings({
                    notifyOnTaskAdd: !projectSettings.notifyOnTaskAdd,
                  })
                }
                style={styles.shareNotifyCheckboxRow}
              >
                <View
                  style={[
                    styles.shareCheckboxBox,
                    {
                      borderColor: projectSettings.notifyOnTaskAdd
                        ? accentBlue
                        : borderColor,
                      backgroundColor: projectSettings.notifyOnTaskAdd
                        ? accentBlue
                        : "transparent",
                    },
                  ]}
                >
                  {projectSettings.notifyOnTaskAdd ? (
                    <Ionicons name="checkmark" size={11} color="#FFFFFF" />
                  ) : null}
                </View>
                <NativeText
                  style={{
                    color: fieldText,
                    fontSize: 12,
                  }}
                >
                  Notify when tasks are added to the project
                </NativeText>
              </Pressable>
            </View>
            ) : (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor,
                  backgroundColor: subtleSurface,
                }}
              >
                <Ionicons
                  name="lock-closed-outline"
                  size={15}
                  color={mutedText}
                />
                <NativeText
                  style={{
                    flex: 1,
                    color: mutedText,
                    fontSize: 12,
                    lineHeight: 17,
                  }}
                >
                  Your role:{" "}
                  <NativeText style={{ color: fieldText, fontWeight: "700" }}>
                    {currentUserRole}
                  </NativeText>
                  {" — "}
                  {ROLE_DESCRIPTIONS[currentUserRole]} Only the project owner
                  (Project admin) can invite members or edit permissions.
                </NativeText>
              </View>
            )}

            {/* Divider */}
            <View
              style={[
                styles.shareSectionDivider,
                { backgroundColor: isDarkmode ? "#2C313E" : "#EFEFEF" },
              ]}
            />

            {/* 2. Access settings */}
            <View style={{ marginBottom: 16 }}>
              <NativeText
                style={{
                  color: fieldText,
                  fontSize: 13,
                  fontWeight: "600",
                  marginBottom: 8,
                }}
              >
                Access settings
              </NativeText>

              <View
                ref={(node) => {
                  dropdownTriggerRefs.current.accessScope = node;
                }}
                collapsable={false}
              >
                <Pressable
                  disabled={!canManageProject}
                  onPress={() => openAnchoredDropdown("accessScope")}
                  style={[
                    styles.shareAccessSelectBtn,
                    {
                      backgroundColor: isDarkmode ? "#1A1D24" : "#FFFFFF",
                      borderColor,
                      opacity: canManageProject ? 1 : 0.78,
                    },
                  ]}
                >
                  <View style={styles.shareAccessLeft}>
                    <Ionicons
                      name={
                        projectSettings.accessScope === "workspace"
                          ? "people-outline"
                          : "lock-closed-outline"
                      }
                      size={16}
                      color={mutedText}
                      style={{ marginRight: 8 }}
                    />
                    <NativeText
                      style={{
                        color: fieldText,
                        fontSize: 13,
                        fontWeight: "500",
                      }}
                    >
                      {projectSettings.accessScope === "workspace"
                        ? "My workspace"
                        : "Private to members"}
                    </NativeText>
                  </View>
                  {canManageProject ? (
                    <Ionicons name="chevron-down" size={14} color={mutedText} />
                  ) : null}
                </Pressable>
              </View>
            </View>

            {/* 3. Who has access */}
            <View style={{ zIndex: 10 }}>
              <View style={styles.shareWhoHeaderRow}>
                <NativeText
                  style={{
                    color: fieldText,
                    fontSize: 13,
                    fontWeight: "600",
                  }}
                >
                  Who has access ({totalPeopleCount})
                </NativeText>
                {canManageProject ? (
                  <Pressable onPress={() => setShowNotifPanel((prev) => !prev)}>
                    <NativeText
                      style={{
                        color: accentBlue,
                        fontSize: 12,
                        fontWeight: "500",
                      }}
                    >
                      {showNotifPanel
                        ? "Hide notifications"
                        : "Manage notifications"}
                    </NativeText>
                  </Pressable>
                ) : null}
              </View>

              {canManageProject && showNotifPanel ? (
                <View
                  style={[
                    styles.shareNotifInfoBox,
                    {
                      backgroundColor: subtleSurface,
                      borderColor,
                    },
                  ]}
                >
                  <NativeText
                    style={{
                      color: fieldText,
                      fontSize: 12,
                      fontWeight: "600",
                      marginBottom: 4,
                    }}
                  >
                    Project Notification Settings
                  </NativeText>
                  <NativeText style={{ color: mutedText, fontSize: 11.5 }}>
                    {projectSettings.notifyOnTaskAdd
                      ? "Members will be notified whenever new tasks are added."
                      : "Task-added notifications are currently muted. Toggle the checkbox above to notify members."}
                  </NativeText>
                </View>
              ) : null}

              {/* Project Owner (Project admin) */}
              <View style={styles.shareMemberRow}>
                <View
                  style={[
                    styles.shareMemberAvatar,
                    { backgroundColor: "#F5B4F3" },
                  ]}
                >
                  <NativeText
                    style={{
                      color: "#1F2937",
                      fontSize: 11,
                      fontWeight: "700",
                    }}
                  >
                    {owner.initials}
                  </NativeText>
                </View>
                <View style={styles.shareMemberTextCol}>
                  <NativeText
                    numberOfLines={1}
                    style={{
                      color: fieldText,
                      fontSize: 13,
                      fontWeight: "500",
                    }}
                  >
                    {owner.name}
                  </NativeText>
                  <NativeText
                    numberOfLines={1}
                    style={{ color: mutedText, fontSize: 11.5 }}
                  >
                    {owner.email}
                  </NativeText>
                </View>
                <View
                  ref={(node) => {
                    dropdownTriggerRefs.current.ownerRole = node;
                  }}
                  collapsable={false}
                >
                  <View style={styles.shareMemberRoleBtn}>
                    <NativeText
                      style={{
                        color: mutedText,
                        fontSize: 12,
                        fontWeight: "600",
                      }}
                    >
                      Project admin
                    </NativeText>
                  </View>
                </View>
              </View>

              {/* Row D+: Invited Members */}
              {projectSettings.members.map((member) => {
                const menuId = `member-${member.id}`;
                return (
                  <View key={member.id} style={styles.shareMemberRow}>
                    <View
                      style={[
                        styles.shareMemberAvatar,
                        { backgroundColor: member.avatarColor || "#93C5FD" },
                      ]}
                    >
                      <NativeText
                        style={{
                          color: "#1F2937",
                          fontSize: 11,
                          fontWeight: "700",
                        }}
                      >
                        {getUserInitials(member.name, member.email)}
                      </NativeText>
                    </View>
                    <View style={styles.shareMemberTextCol}>
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 6,
                        }}
                      >
                        <NativeText
                          numberOfLines={1}
                          style={{
                            color: fieldText,
                            fontSize: 13,
                            fontWeight: "500",
                            flexShrink: 1,
                          }}
                        >
                          {member.name}
                        </NativeText>
                        {member.inviteStatus === "pending" ? (
                          <View
                            style={{
                              paddingHorizontal: 6,
                              paddingVertical: 1.5,
                              borderRadius: 10,
                              backgroundColor: isDarkmode
                                ? "rgba(245, 158, 11, 0.2)"
                                : "#FEF3C7",
                            }}
                          >
                            <NativeText
                              style={{
                                color: isDarkmode ? "#FBBF24" : "#B45309",
                                fontSize: 10,
                                fontWeight: "700",
                              }}
                            >
                              Pending
                            </NativeText>
                          </View>
                        ) : null}
                      </View>
                      <NativeText
                        numberOfLines={1}
                        style={{ color: mutedText, fontSize: 11.5 }}
                      >
                        {member.email}
                      </NativeText>
                    </View>
                    <View
                      ref={(node) => {
                        dropdownTriggerRefs.current[menuId] = node;
                      }}
                      collapsable={false}
                    >
                      <Pressable
                        disabled={!canManageProject}
                        onPress={() => openAnchoredDropdown(menuId)}
                        style={styles.shareMemberRoleBtn}
                      >
                        <NativeText
                          style={{
                            color: mutedText,
                            fontSize: 12,
                            marginRight: canManageProject ? 3 : 0,
                          }}
                        >
                          {member.role}
                        </NativeText>
                        {canManageProject ? (
                          <Ionicons
                            name="chevron-down"
                            size={12}
                            color={mutedText}
                          />
                        ) : null}
                      </Pressable>
                    </View>
                  </View>
                );
              })}
            </View>
          </ScrollView>

          {/* Footer: Copy project link */}
          <View
            style={[
              styles.shareModalFooter,
              { borderTopColor: isDarkmode ? "#2C313E" : "#EFEFEF" },
            ]}
          >
            <Pressable
              onPress={() => void handleCopyProjectLink()}
              style={({ pressed }) => [
                styles.shareCopyLinkBtn,
                {
                  borderColor: copiedLink ? "#2E9E5B" : borderColor,
                  backgroundColor: pressed ? subtleSurface : cardSurface,
                },
              ]}
            >
              <Ionicons
                name={copiedLink ? "checkmark-outline" : "link-outline"}
                size={15}
                color={copiedLink ? "#2E9E5B" : fieldText}
                style={{ marginRight: 6 }}
              />
              <NativeText
                style={{
                  color: copiedLink ? "#2E9E5B" : fieldText,
                  fontSize: 12.5,
                  fontWeight: "500",
                }}
              >
                {copiedLink ? "Link copied!" : "Copy project link"}
              </NativeText>
            </Pressable>
          </View>
        </View>

        {/* Top-Level Floating Dropdown Overlay (Overlaps entire modal card & ScrollView) */}
        {activeDropdown && activeDropdownLayout ? (
          <>
            <Pressable
              accessibilityLabel="Close dropdown"
              onPress={() => setActiveDropdown(null)}
              style={styles.shareDropdownDismissLayer}
            />
            <View
              style={[
                styles.shareDropdownMenuOverlay,
                {
                  top: activeDropdownLayout.top,
                  left: activeDropdownLayout.left,
                  width: activeDropdownLayout.width,
                  backgroundColor: dropdownSurface,
                  borderColor,
                },
              ]}
            >
              {activeDropdown.key === "accessScope" ? (
                <>
                  <Pressable
                    onPress={() => {
                      onUpdateSettings({ accessScope: "workspace" });
                      setActiveDropdown(null);
                    }}
                    style={({ pressed }) => [
                      styles.shareAccessOptionRow,
                      pressed && { backgroundColor: subtleSurface },
                    ]}
                  >
                    <Ionicons
                      name="people-outline"
                      size={16}
                      color={fieldText}
                      style={{ marginRight: 10 }}
                    />
                    <View style={{ flex: 1 }}>
                      <NativeText
                        style={{
                          color: fieldText,
                          fontSize: 13,
                          fontWeight: "600",
                        }}
                      >
                        My workspace
                      </NativeText>
                      <NativeText style={{ color: mutedText, fontSize: 11.5 }}>
                        Members of the My workspace team can find this project.
                      </NativeText>
                    </View>
                    {projectSettings.accessScope === "workspace" ? (
                      <Ionicons
                        name="checkmark"
                        size={15}
                        color={accentBlue}
                      />
                    ) : null}
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      onUpdateSettings({ accessScope: "private" });
                      setActiveDropdown(null);
                    }}
                    style={({ pressed }) => [
                      styles.shareAccessOptionRow,
                      pressed && { backgroundColor: subtleSurface },
                    ]}
                  >
                    <Ionicons
                      name="lock-closed-outline"
                      size={16}
                      color={fieldText}
                      style={{ marginRight: 10 }}
                    />
                    <View style={{ flex: 1 }}>
                      <NativeText
                        style={{
                          color: fieldText,
                          fontSize: 13,
                          fontWeight: "600",
                        }}
                      >
                        Private to members
                      </NativeText>
                      <NativeText style={{ color: mutedText, fontSize: 11.5 }}>
                        Only invited project members can find and open this
                        project.
                      </NativeText>
                    </View>
                    {projectSettings.accessScope === "private" ? (
                      <Ionicons
                        name="checkmark"
                        size={15}
                        color={accentBlue}
                      />
                    ) : null}
                  </Pressable>
                </>
              ) : activeDropdown.key === "inviteRole" ? (
                NON_ADMIN_ROLE_OPTIONS.map((roleOpt) => (
                  <Pressable
                    key={`ov-inv-${roleOpt}`}
                    onPress={() => {
                      setInviteRole(roleOpt);
                      setActiveDropdown(null);
                    }}
                    style={({ pressed }) => [
                      styles.shareDropdownItem,
                      { alignItems: "flex-start", paddingVertical: 8 },
                      pressed && { backgroundColor: subtleSurface },
                    ]}
                  >
                    <View style={{ flex: 1, marginRight: 8 }}>
                      <NativeText
                        style={{
                          color:
                            inviteRole === roleOpt ? accentBlue : fieldText,
                          fontSize: 12.5,
                          fontWeight: inviteRole === roleOpt ? "600" : "500",
                        }}
                      >
                        {roleOpt}
                      </NativeText>
                      <NativeText
                        style={{
                          color: mutedText,
                          fontSize: 10.5,
                          marginTop: 1,
                        }}
                      >
                        {ROLE_DESCRIPTIONS[roleOpt]}
                      </NativeText>
                    </View>
                    {inviteRole === roleOpt ? (
                      <Ionicons
                        name="checkmark"
                        size={14}
                        color={accentBlue}
                        style={{ marginTop: 2 }}
                      />
                    ) : null}
                  </Pressable>
                ))
              ) : activeDropdownMember ? (
                <>
                  {NON_ADMIN_ROLE_OPTIONS.map((opt) => (
                    <Pressable
                      key={`ov-m-${activeDropdownMember.id}-${opt}`}
                      onPress={() => {
                        setActiveDropdown(null);
                        if (activeDropdownMember.role !== opt) {
                          setPendingRoleChange({
                            kind: "role",
                            member: activeDropdownMember,
                            nextRole: opt,
                          });
                        }
                      }}
                      style={({ pressed }) => [
                        styles.shareDropdownItem,
                        { alignItems: "flex-start", paddingVertical: 8 },
                        pressed && { backgroundColor: subtleSurface },
                      ]}
                    >
                      <View style={{ flex: 1, marginRight: 8 }}>
                        <NativeText
                          style={{
                            color:
                              activeDropdownMember.role === opt
                                ? accentBlue
                                : fieldText,
                            fontSize: 12.5,
                            fontWeight:
                              activeDropdownMember.role === opt ? "600" : "500",
                          }}
                        >
                          {opt}
                        </NativeText>
                        <NativeText
                          style={{
                            color: mutedText,
                            fontSize: 10.5,
                            marginTop: 1,
                          }}
                        >
                          {ROLE_DESCRIPTIONS[opt]}
                        </NativeText>
                      </View>
                      {activeDropdownMember.role === opt ? (
                        <Ionicons
                          name="checkmark"
                          size={14}
                          color={accentBlue}
                          style={{ marginTop: 2 }}
                        />
                      ) : null}
                    </Pressable>
                  ))}
                  <View
                    style={{
                      height: 1,
                      backgroundColor: borderColor,
                      marginVertical: 3,
                    }}
                  />
                  <Pressable
                    onPress={() => {
                      setActiveDropdown(null);
                      setPendingRoleChange({
                        kind: "remove",
                        member: activeDropdownMember,
                      });
                    }}
                    style={({ pressed }) => [
                      styles.shareDropdownItem,
                      pressed && { backgroundColor: subtleSurface },
                    ]}
                  >
                    <NativeText
                      style={{
                        color: "#DC4C3E",
                        fontSize: 12.5,
                        fontWeight: "500",
                      }}
                    >
                      Remove access
                    </NativeText>
                  </Pressable>
                </>
              ) : null}
            </View>
          </>
        ) : null}

        {/* Role Change / Remove Member Confirmation Overlay */}
        {pendingRoleChange ? (
          <View
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: "rgba(0, 0, 0, 0.55)",
              alignItems: "center",
              justifyContent: "center",
              padding: 20,
              zIndex: 99999,
            }}
          >
            <View
              style={{
                width: Math.min(360, windowWidth - 40),
                backgroundColor: cardSurface,
                borderColor,
                borderWidth: 1,
                borderRadius: 12,
                padding: 18,
                shadowColor: "#000",
                shadowOffset: { width: 0, height: 10 },
                shadowOpacity: 0.3,
                shadowRadius: 20,
                elevation: 30,
              }}
            >
              <NativeText
                style={{
                  color: fieldText,
                  fontSize: 15,
                  fontWeight: "700",
                  marginBottom: 8,
                }}
              >
                {pendingRoleChange.kind === "role"
                  ? "Confirm role change"
                  : "Remove member access?"}
              </NativeText>
              <NativeText
                style={{
                  color: mutedText,
                  fontSize: 13,
                  lineHeight: 19,
                  marginBottom: 12,
                }}
              >
                {pendingRoleChange.kind === "role" ? (
                  <>
                    Change{" "}
                    <NativeText style={{ color: fieldText, fontWeight: "600" }}>
                      {pendingRoleChange.member.name}
                    </NativeText>{" "}
                    ({pendingRoleChange.member.email}) from{" "}
                    <NativeText style={{ color: fieldText, fontWeight: "600" }}>
                      {pendingRoleChange.member.role}
                    </NativeText>{" "}
                    to{" "}
                    <NativeText style={{ color: accentBlue, fontWeight: "700" }}>
                      {pendingRoleChange.nextRole}
                    </NativeText>
                    ?
                  </>
                ) : (
                  <>
                    Remove{" "}
                    <NativeText style={{ color: fieldText, fontWeight: "600" }}>
                      {pendingRoleChange.member.name}
                    </NativeText>{" "}
                    ({pendingRoleChange.member.email}) from this project? They
                    will lose access to project tasks.
                  </>
                )}
              </NativeText>
              {pendingRoleChange.kind === "role" ? (
                <View
                  style={{
                    backgroundColor: subtleSurface,
                    borderColor,
                    borderWidth: 1,
                    borderRadius: 8,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    marginBottom: 14,
                  }}
                >
                  <NativeText
                    style={{
                      color: fieldText,
                      fontSize: 12,
                      fontWeight: "600",
                      marginBottom: 2,
                    }}
                  >
                    {pendingRoleChange.nextRole} privileges
                  </NativeText>
                  <NativeText
                    style={{ color: mutedText, fontSize: 11.5, lineHeight: 16 }}
                  >
                    {ROLE_DESCRIPTIONS[pendingRoleChange.nextRole]}
                  </NativeText>
                </View>
              ) : null}
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "flex-end",
                  gap: 8,
                }}
              >
                <Pressable
                  onPress={() => setPendingRoleChange(null)}
                  style={{
                    paddingHorizontal: 13,
                    paddingVertical: 7,
                    borderRadius: 7,
                    borderWidth: 1,
                    borderColor,
                    backgroundColor: subtleSurface,
                  }}
                >
                  <NativeText
                    style={{
                      color: fieldText,
                      fontSize: 13,
                      fontWeight: "500",
                    }}
                  >
                    Cancel
                  </NativeText>
                </Pressable>
                <Pressable
                  onPress={handleConfirmRoleChange}
                  style={{
                    paddingHorizontal: 14,
                    paddingVertical: 7,
                    borderRadius: 7,
                    backgroundColor:
                      pendingRoleChange.kind === "remove"
                        ? "#DC4C3E"
                        : accentBlue,
                  }}
                >
                  <NativeText
                    style={{
                      color: "#FFFFFF",
                      fontSize: 13,
                      fontWeight: "600",
                    }}
                  >
                    {pendingRoleChange.kind === "remove"
                      ? "Remove"
                      : "Confirm"}
                  </NativeText>
                </Pressable>
              </View>
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

export type TaskProjectHeaderProps = {
  projectId?: string;
  projectSettings: ProjectSettingsState;
  viewMode: string;
  themeColors: TaskThemeColors;
  iconColor?: string;
  canManageProject?: boolean;
  currentUserRole?: ProjectMemberRole;
  projectOwner?: ProjectOwnerInfo;
  onSelectViewMode: (mode: string) => void;
  onUpdateSettings: (patch: Partial<ProjectSettingsState>) => void;
  onNavigateAdd?: () => void;
  // Shown in the actions menu only when provided (owned, non-default projects).
  onDeleteProject?: () => void;
};

export default function TaskProjectHeader({
  projectId = "personal_todos",
  projectSettings,
  viewMode,
  themeColors,
  iconColor = "#89A8F6",
  canManageProject = true,
  currentUserRole = "Project admin",
  projectOwner,
  onSelectViewMode,
  onUpdateSettings,
  onDeleteProject,
}: TaskProjectHeaderProps) {
  const { width: windowWidth } = useWindowDimensions();
  const {
    isDarkmode,
    cardSurface,
    subtleSurface,
    borderColor,
    fieldText,
    mutedText,
  } = themeColors;

  const { tr } = useAppPreferences();
  const signedInOwner = getCurrentUserIdentity();
  const owner = projectOwner
    ? {
        uid: projectOwner.uid,
        name: projectOwner.name || projectOwner.email.split("@")[0] || "Owner",
        email: projectOwner.email,
        initials: getUserInitials(projectOwner.name, projectOwner.email),
      }
    : signedInOwner;

  const [isEditingName, setIsEditingName] = useState<boolean>(false);
  const [nameDraft, setNameDraft] = useState<string>(
    projectSettings.projectName
  );
  const [titleHovered, setTitleHovered] = useState<boolean>(false);
  const [actionsBtnHovered, setActionsBtnHovered] = useState<boolean>(false);
  const [hoveredActionKey, setHoveredActionKey] = useState<
    null | "rename" | "share" | "copy" | "delete"
  >(null);
  const [shareHovered, setShareHovered] = useState<boolean>(false);

  const [showShareModal, setShowShareModal] = useState<boolean>(false);
  const [activePopover, setActivePopover] = useState<null | "actions">(null);
  const [popoverAnchor, setPopoverAnchor] = useState<AnchorRect | null>(null);

  const actionsTriggerRef = useRef<React.ComponentRef<typeof View> | null>(
    null
  );
  const nameInputRef = useRef<any>(null);
  const renameOpenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const renameFocusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const blurGuardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ignoreInitialBlurRef = useRef<boolean>(false);

  useEffect(() => {
    return () => {
      if (renameOpenTimerRef.current) clearTimeout(renameOpenTimerRef.current);
      if (renameFocusTimerRef.current) {
        clearTimeout(renameFocusTimerRef.current);
      }
      if (blurGuardTimerRef.current) clearTimeout(blurGuardTimerRef.current);
    };
  }, []);

  const focusNameInput = useCallback(() => {
    if (renameFocusTimerRef.current) {
      clearTimeout(renameFocusTimerRef.current);
    }
    renameFocusTimerRef.current = setTimeout(() => {
      nameInputRef.current?.focus?.();
      if (
        Platform.OS === "web" &&
        typeof nameInputRef.current?.select === "function"
      ) {
        nameInputRef.current.select();
      }
    }, 30);
  }, []);

  const startEditingName = useCallback(() => {
    const wasPopoverOpen = activePopover !== null;
    setActivePopover(null);
    setHoveredActionKey(null);
    setNameDraft(projectSettings.projectName);

    if (renameOpenTimerRef.current) clearTimeout(renameOpenTimerRef.current);
    if (blurGuardTimerRef.current) clearTimeout(blurGuardTimerRef.current);

    if (wasPopoverOpen) {
      ignoreInitialBlurRef.current = true;
      renameOpenTimerRef.current = setTimeout(() => {
        setIsEditingName(true);
        focusNameInput();
        blurGuardTimerRef.current = setTimeout(() => {
          ignoreInitialBlurRef.current = false;
        }, 200);
      }, 60);
    } else {
      ignoreInitialBlurRef.current = false;
      setIsEditingName(true);
      focusNameInput();
    }
  }, [activePopover, focusNameInput, projectSettings.projectName]);

  const commitNameEdit = useCallback(() => {
    const trimmed = nameDraft.trim() || "Personal to-dos";
    setIsEditingName(false);
    if (trimmed !== projectSettings.projectName) {
      onUpdateSettings({ projectName: trimmed });
    }
  }, [nameDraft, onUpdateSettings, projectSettings.projectName]);

  const handleNameBlur = useCallback(() => {
    if (ignoreInitialBlurRef.current) {
      nameInputRef.current?.focus?.();
      return;
    }
    commitNameEdit();
  }, [commitNameEdit]);

  const cancelNameEdit = useCallback(() => {
    ignoreInitialBlurRef.current = false;
    setNameDraft(projectSettings.projectName);
    setIsEditingName(false);
  }, [projectSettings.projectName]);

  const openAnchoredPopover = useCallback(
    (
      kind: "actions",
      refObj: React.RefObject<React.ComponentRef<typeof View> | null>
    ) => {
      if (activePopover === kind) {
        setActivePopover(null);
        return;
      }
      const node = refObj.current;
      if (node && typeof node.measureInWindow === "function") {
        node.measureInWindow(
          (x: number, y: number, width: number, height: number) => {
            setPopoverAnchor(
              width > 0 || height > 0 ? { x, y, width, height } : null
            );
            setActivePopover(kind);
          }
        );
      } else {
        setPopoverAnchor(null);
        setActivePopover(kind);
      }
    },
    [activePopover]
  );

  const handleQuickCopyLink = useCallback(async () => {
    setActivePopover(null);
    const url = buildProjectShareLink(projectSettings.projectName, owner.uid);
    const ok = await copyTextCrossPlatform(
      url,
      `Share ${projectSettings.projectName}`
    );
    showTaskMessage(
      ok ? "Link copied" : "Project link",
      ok ? "Project link copied to clipboard." : url
    );
  }, [owner.uid, projectSettings.projectName]);

  const popoverLeft = popoverAnchor
    ? Math.max(12, Math.min(popoverAnchor.x, windowWidth - 216))
    : 20;
  const popoverTop = popoverAnchor
    ? popoverAnchor.y + popoverAnchor.height + 6
    : 92;

  const activeTabBg = isDarkmode ? "rgba(79, 134, 247, 0.18)" : "#EEF2FD";
  const activeTabText = isDarkmode ? "#7EA8FF" : "#3162D1";
  const shareBtnBg = "#2C63C9";
  const tooltipTitle =
    projectSettings.accessScope === "workspace"
      ? "My workspace"
      : "Private to members";
  const tooltipBody =
    projectSettings.accessScope === "workspace"
      ? "Members of the My workspace team can find this project."
      : "Only invited project members can find this project.";

  return (
    <View
      style={[
        styles.headerRoot,
        {
          backgroundColor: cardSurface,
          borderBottomColor: borderColor,
        },
      ]}
    >
      {/* Row 1: Editable Title & Actions | Avatars & Share */}
      <View style={styles.topRow}>
        <View style={styles.topRowLeft}>
          {/* Editable Project Title ("Personal to-dos") */}
          {isEditingName ? (
            <View style={styles.projectNameInputWrap}>
              <NativeTextInput
                ref={nameInputRef}
                autoFocus
                selectTextOnFocus
                value={nameDraft}
                onChangeText={setNameDraft}
                onBlur={handleNameBlur}
                onSubmitEditing={commitNameEdit}
                onKeyPress={(e) => {
                  if (e.nativeEvent.key === "Escape") {
                    cancelNameEdit();
                  }
                }}
                maxLength={60}
                style={[
                  styles.projectNameInput,
                  {
                    color: fieldText,
                    backgroundColor: isDarkmode ? "#1A1D24" : "#FFFFFF",
                  },
                  Platform.OS === "web"
                    ? ({ outlineStyle: "none" } as any)
                    : null,
                ]}
              />
            </View>
          ) : (
            <View
              {...(Platform.OS === "web"
                ? ({
                    onMouseEnter: () => setTitleHovered(true),
                    onMouseLeave: () => setTitleHovered(false),
                  } as any)
                : {})}
            >
              <Pressable
                accessibilityLabel={
                  canManageProject ? "Rename project" : "Project title"
                }
                disabled={!canManageProject}
                onPress={() => {
                  if (!canManageProject) return;
                  startEditingName();
                }}
                style={[
                  styles.projectTitleBtn,
                  canManageProject && titleHovered
                    ? {
                        backgroundColor: subtleSurface,
                        borderColor,
                      }
                    : null,
                ]}
              >
                <NativeText
                  numberOfLines={1}
                  style={{
                    color: fieldText,
                    fontSize: 17,
                    fontWeight: "600",
                    maxWidth: windowWidth < 540 ? 150 : 260,
                  }}
                >
                  {projectSettings.projectName}
                </NativeText>
              </Pressable>
            </View>
          )}

          {!canManageProject ? (
            <View
              style={{
                paddingHorizontal: 8,
                paddingVertical: 2.5,
                borderRadius: 12,
                borderWidth: 1,
                borderColor,
                backgroundColor: subtleSurface,
              }}
            >
              <NativeText
                style={{
                  color: mutedText,
                  fontSize: 11,
                  fontWeight: "600",
                }}
              >
                {currentUserRole}
              </NativeText>
            </View>
          ) : null}

          {/* Project Chevron Menu (⌄) */}
          <View ref={actionsTriggerRef} collapsable={false}>
            <Pressable
              accessibilityLabel="Project actions"
              onPress={() => {
                setHoveredActionKey(null);
                openAnchoredPopover("actions", actionsTriggerRef);
              }}
              onHoverIn={() => setActionsBtnHovered(true)}
              onHoverOut={() => setActionsBtnHovered(false)}
              style={({ pressed }) => [
                styles.smallHeaderIconBtn,
                (pressed || actionsBtnHovered || activePopover === "actions") && {
                  backgroundColor: subtleSurface,
                },
                Platform.OS === "web" ? ({ cursor: "pointer" } as any) : null,
              ]}
            >
              <Ionicons name="chevron-down" size={14} color={mutedText} />
            </Pressable>
          </View>
        </View>

        {/* Right Side: Overlapping Member Avatars + Blue Share Button */}
        <View style={styles.topRowRight}>
          <Pressable
            accessibilityLabel="View project members"
            onPress={() => setShowShareModal(true)}
            style={styles.avatarStackBtn}
          >
            <View
              style={[
                styles.headerAvatarCircle,
                {
                  backgroundColor: "#F5B4F3",
                  borderColor: cardSurface,
                  zIndex: 3,
                },
              ]}
            >
              <NativeText
                style={{
                  color: "#1F2937",
                  fontSize: 10.5,
                  fontWeight: "700",
                }}
              >
                {owner.initials}
              </NativeText>
            </View>
            {projectSettings.members.slice(0, 1).map((m) => (
              <View
                key={`hdr-av-${m.id}`}
                style={[
                  styles.headerAvatarCircle,
                  styles.headerAvatarOverlap,
                  {
                    backgroundColor: m.avatarColor || "#93C5FD",
                    borderColor: cardSurface,
                    zIndex: 2,
                  },
                ]}
              >
                <NativeText
                  style={{
                    color: "#1F2937",
                    fontSize: 10,
                    fontWeight: "700",
                  }}
                >
                  {getUserInitials(m.name, m.email)}
                </NativeText>
              </View>
            ))}
            <View
              style={[
                styles.headerAvatarCircle,
                styles.headerAvatarOverlap,
                {
                  backgroundColor: isDarkmode ? "#2D323E" : "#ECEEF2",
                  borderColor: cardSurface,
                  zIndex: 1,
                },
              ]}
            >
              <Ionicons
                name="ellipsis-horizontal"
                size={12}
                color={mutedText}
              />
            </View>
          </Pressable>

          {/* Share Button + Hover-Only Dark Tooltip */}
          <View
            style={styles.shareBtnWrapper}
            {...(Platform.OS === "web"
              ? ({
                  onMouseEnter: () => setShareHovered(true),
                  onMouseLeave: () => setShareHovered(false),
                } as any)
              : {})}
          >
            <Pressable
              accessibilityLabel="Share project"
              onPress={() => {
                setShareHovered(false);
                setShowShareModal(true);
              }}
              style={({ pressed }) => [
                styles.shareBlueBtn,
                {
                  backgroundColor: shareBtnBg,
                  opacity: pressed ? 0.88 : 1,
                },
              ]}
            >
              <Ionicons
                name={
                  projectSettings.accessScope === "workspace"
                    ? "business-outline"
                    : "lock-closed-outline"
                }
                size={14}
                color="#FFFFFF"
                style={{ marginRight: 6 }}
              />
              <NativeText
                style={{
                  color: "#FFFFFF",
                  fontSize: 13,
                  fontWeight: "600",
                }}
              >
                {tr("Share")}
              </NativeText>
            </Pressable>

            {shareHovered && !showShareModal ? (
              <View pointerEvents="none" style={styles.shareTooltipContainer}>
                <View style={styles.shareTooltipArrow} />
                <View style={styles.shareTooltipCard}>
                  <NativeText style={styles.shareTooltipTitle}>
                    {tooltipTitle}
                  </NativeText>
                  <View style={styles.shareTooltipDivider} />
                  <NativeText style={styles.shareTooltipBody}>
                    {tooltipBody}
                  </NativeText>
                </View>
              </View>
            ) : null}
          </View>
        </View>
      </View>

      {/* Row 2: Horizontal Navigation Tabs (Overview | List | Board | Timeline | Dashboard | Calendar) */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabsBarContent}
        style={styles.tabsBarScroll}
      >
        {VIEW_TABS.map((tab) => {
          const isActive = viewMode === tab.key;
          return (
            <Pressable
              key={tab.key}
              onPress={() => onSelectViewMode(tab.key)}
              style={({ pressed }) => [
                styles.viewTabPill,
                isActive
                  ? { backgroundColor: activeTabBg }
                  : pressed
                  ? { backgroundColor: subtleSurface }
                  : null,
              ]}
            >
              <NativeText
                style={{
                  color: isActive ? activeTabText : mutedText,
                  fontSize: 13,
                  fontWeight: isActive ? "600" : "500",
                }}
              >
                {tr(tab.label)}
              </NativeText>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Anchored Full-Window Popover for Project Actions (⌄) */}
      {activePopover === "actions" ? (
        <Modal
          transparent
          statusBarTranslucent
          visible
          animationType="fade"
          onRequestClose={() => setActivePopover(null)}
        >
          <View style={styles.popoverModalRoot}>
            <Pressable
              accessibilityLabel="Close menu"
              onPress={() => {
                setHoveredActionKey(null);
                setActivePopover(null);
              }}
              style={styles.popoverModalBackdrop}
            />
            <View
              style={[
                styles.anchoredPopoverCard,
                {
                  top: popoverTop,
                  left: popoverLeft,
                  backgroundColor: cardSurface,
                  borderColor,
                },
              ]}
            >
              {canManageProject ? (
              <Pressable
                onPress={startEditingName}
                onHoverIn={() => setHoveredActionKey("rename")}
                onHoverOut={() =>
                  setHoveredActionKey((prev) =>
                    prev === "rename" ? null : prev
                  )
                }
                style={({ pressed }) => [
                  styles.popoverActionRow,
                  (pressed || hoveredActionKey === "rename") && {
                    backgroundColor: subtleSurface,
                  },
                  Platform.OS === "web" ? ({ cursor: "pointer" } as any) : null,
                ]}
              >
                <Ionicons
                  name="pencil-outline"
                  size={15}
                  color={hoveredActionKey === "rename" ? "#E75246" : fieldText}
                  style={{ marginRight: 8 }}
                />
                <NativeText
                  style={{
                    color: fieldText,
                    fontSize: 13,
                    fontWeight: hoveredActionKey === "rename" ? "600" : "400",
                  }}
                >
                  Rename project
                </NativeText>
              </Pressable>
              ) : null}
              <Pressable
                onPress={() => {
                  setHoveredActionKey(null);
                  setActivePopover(null);
                  setShowShareModal(true);
                }}
                onHoverIn={() => setHoveredActionKey("share")}
                onHoverOut={() =>
                  setHoveredActionKey((prev) =>
                    prev === "share" ? null : prev
                  )
                }
                style={({ pressed }) => [
                  styles.popoverActionRow,
                  (pressed || hoveredActionKey === "share") && {
                    backgroundColor: subtleSurface,
                  },
                  Platform.OS === "web" ? ({ cursor: "pointer" } as any) : null,
                ]}
              >
                <Ionicons
                  name="people-outline"
                  size={15}
                  color={hoveredActionKey === "share" ? "#E75246" : fieldText}
                  style={{ marginRight: 8 }}
                />
                <NativeText
                  style={{
                    color: fieldText,
                    fontSize: 13,
                    fontWeight: hoveredActionKey === "share" ? "600" : "400",
                  }}
                >
                  Share & access settings
                </NativeText>
              </Pressable>
              <Pressable
                onPress={() => {
                  setHoveredActionKey(null);
                  void handleQuickCopyLink();
                }}
                onHoverIn={() => setHoveredActionKey("copy")}
                onHoverOut={() =>
                  setHoveredActionKey((prev) =>
                    prev === "copy" ? null : prev
                  )
                }
                style={({ pressed }) => [
                  styles.popoverActionRow,
                  (pressed || hoveredActionKey === "copy") && {
                    backgroundColor: subtleSurface,
                  },
                  Platform.OS === "web" ? ({ cursor: "pointer" } as any) : null,
                ]}
              >
                <Ionicons
                  name="link-outline"
                  size={15}
                  color={hoveredActionKey === "copy" ? "#E75246" : fieldText}
                  style={{ marginRight: 8 }}
                />
                <NativeText
                  style={{
                    color: fieldText,
                    fontSize: 13,
                    fontWeight: hoveredActionKey === "copy" ? "600" : "400",
                  }}
                >
                  Copy project link
                </NativeText>
              </Pressable>
              {onDeleteProject ? (
                <Pressable
                  onPress={() => {
                    setHoveredActionKey(null);
                    setActivePopover(null);
                    onDeleteProject();
                  }}
                  onHoverIn={() => setHoveredActionKey("delete")}
                  onHoverOut={() =>
                    setHoveredActionKey((prev) =>
                      prev === "delete" ? null : prev
                    )
                  }
                  style={({ pressed }) => [
                    styles.popoverActionRow,
                    (pressed || hoveredActionKey === "delete") && {
                      backgroundColor: subtleSurface,
                    },
                    Platform.OS === "web" ? ({ cursor: "pointer" } as any) : null,
                  ]}
                >
                  <Ionicons
                    name="trash-outline"
                    size={15}
                    color="#DC4C3E"
                    style={{ marginRight: 8 }}
                  />
                  <NativeText
                    style={{
                      color: "#DC4C3E",
                      fontSize: 13,
                      fontWeight: hoveredActionKey === "delete" ? "600" : "400",
                    }}
                  >
                    Delete project
                  </NativeText>
                </Pressable>
              ) : null}
            </View>
          </View>
        </Modal>
      ) : null}

      {/* Full-Window Share Modal */}
      {showShareModal ? (
        <ShareProjectModal
          projectId={projectId}
          projectIconColor={iconColor}
          projectSettings={projectSettings}
          themeColors={themeColors}
          canManageProject={canManageProject}
          currentUserRole={currentUserRole}
          projectOwner={projectOwner}
          onUpdateSettings={onUpdateSettings}
          onClose={() => setShowShareModal(false)}
        />
      ) : null}
    </View>
  );
}

export type TaskOverviewViewProps = {
  projectId?: string;
  projectIconColor?: string;
  projectSettings: ProjectSettingsState;
  taskArray: TaskItem[];
  themeColors: TaskThemeColors;
  canManageProject?: boolean;
  canEditTasks?: boolean;
  currentUserRole?: ProjectMemberRole;
  projectOwner?: ProjectOwnerInfo;
  onUpdateSettings: (patch: Partial<ProjectSettingsState>) => void;
  onSelectViewMode: (mode: string) => void;
  onNavigateAdd: () => void;
};

export function TaskOverviewView({
  projectId = "personal_todos",
  projectIconColor = "#89A8F6",
  projectSettings,
  taskArray,
  themeColors,
  canManageProject = true,
  canEditTasks = true,
  currentUserRole = "Project admin",
  projectOwner,
  onUpdateSettings,
  onSelectViewMode,
  onNavigateAdd,
}: TaskOverviewViewProps) {
  // Safari-style bar: collapse on scroll down, expand on scroll up
  const onBarScroll = useCollapseOnScroll();
  const { cardSurface, subtleSurface, borderColor, fieldText, mutedText } =
    themeColors;
  const { isMobile, mobileWithControlsClearance } = useResponsiveLayout();
  const signedInOwner = getCurrentUserIdentity();
  const owner = projectOwner
    ? {
        uid: projectOwner.uid,
        name: projectOwner.name || projectOwner.email.split("@")[0] || "Owner",
        email: projectOwner.email,
        initials: getUserInitials(projectOwner.name, projectOwner.email),
      }
    : signedInOwner;

  const [descDraft, setDescDraft] = useState<string>(
    projectSettings.projectDescription
  );
  const [editingDesc, setEditingDesc] = useState<boolean>(false);
  const [showShareModal, setShowShareModal] = useState<boolean>(false);
  const [addMemberHovered, setAddMemberHovered] = useState<boolean>(false);

  const totalCount = taskArray.length;
  const completedCount = taskArray.filter(
    (t) => t.status === "Completed"
  ).length;
  const inProgressCount = taskArray.filter(
    (t) => t.status === "In Progress"
  ).length;
  const todoCount = totalCount - completedCount - inProgressCount;
  const completionPct =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <ScrollView
      onScroll={onBarScroll}
      scrollEventThrottle={16}
      style={{ flex: 1 }}
      contentContainerStyle={[
        styles.overviewScrollContent,
        isMobile && {
          paddingHorizontal: 12,
          paddingTop: 12,
          paddingBottom: mobileWithControlsClearance,
        },
      ]}
    >
      <View
        style={[
          styles.overviewCard,
          { backgroundColor: cardSurface, borderColor },
        ]}
      >
        <View style={styles.overviewHeaderRow}>
          <View style={{ flex: 1 }}>
            <NativeText
              style={{ color: fieldText, fontSize: 18, fontWeight: "700" }}
            >
              {projectSettings.projectName}
            </NativeText>
            <NativeText
              style={{ color: mutedText, fontSize: 12.5, marginTop: 2 }}
            >
              {projectSettings.accessScope === "workspace"
                ? "Visible to My workspace"
                : "Private to invited members"}
            </NativeText>
          </View>
          {canEditTasks ? (
            <Pressable
              onPress={onNavigateAdd}
              style={styles.overviewPrimaryAddBtn}
            >
              <Ionicons
                name="add"
                size={15}
                color="#FFFFFF"
                style={{ marginRight: 4 }}
              />
              <NativeText
                style={{ color: "#FFFFFF", fontSize: 12.5, fontWeight: "600" }}
              >
                Add task
              </NativeText>
            </Pressable>
          ) : null}
        </View>

        <NativeText
          style={{
            color: fieldText,
            fontSize: 13.5,
            fontWeight: "600",
            marginTop: 18,
            marginBottom: 8,
          }}
        >
          How we&apos;ll collaborate
        </NativeText>

        {editingDesc && canManageProject ? (
          <View>
            <NativeTextInput
              autoFocus
              multiline
              value={descDraft}
              onChangeText={setDescDraft}
              onBlur={() => {
                setEditingDesc(false);
                onUpdateSettings({ projectDescription: descDraft.trim() });
              }}
              style={[
                styles.overviewDescInput,
                {
                  color: fieldText,
                  backgroundColor: subtleSurface,
                  borderColor: "#E75246",
                },
              ]}
            />
          </View>
        ) : (
          <Pressable
            disabled={!canManageProject}
            onPress={() => {
              if (!canManageProject) return;
              setDescDraft(projectSettings.projectDescription);
              setEditingDesc(true);
            }}
            style={[
              styles.overviewDescBox,
              { backgroundColor: subtleSurface, borderColor },
            ]}
          >
            <NativeText
              style={{ color: fieldText, fontSize: 13, lineHeight: 20 }}
            >
              {projectSettings.projectDescription ||
                (canManageProject
                  ? "Click to add a short description for this project..."
                  : "No project description provided.")}
            </NativeText>
          </Pressable>
        )}

        {/* Quick Metrics */}
        <View style={styles.overviewStatsGrid}>
          {[
            { label: "Total tasks", value: totalCount, color: "#E75246" },
            { label: "To do", value: todoCount, color: "#64748B" },
            { label: "In progress", value: inProgressCount, color: "#E5A00D" },
            {
              label: "Completed",
              value: `${completedCount} (${completionPct}%)`,
              color: "#2E9E5B",
            },
          ].map((stat) => (
            <Pressable
              key={stat.label}
              onPress={() => onSelectViewMode("list")}
              style={[
                styles.overviewStatTile,
                { backgroundColor: subtleSurface, borderColor },
              ]}
            >
              <NativeText
                style={{ color: stat.color, fontSize: 18, fontWeight: "700" }}
              >
                {stat.value}
              </NativeText>
              <NativeText
                style={{ color: mutedText, fontSize: 11.5, marginTop: 2 }}
              >
                {stat.label}
              </NativeText>
            </Pressable>
          ))}
        </View>

        {/* Project Roles */}
        <NativeText
          style={{
            color: fieldText,
            fontSize: 13.5,
            fontWeight: "600",
            marginTop: 20,
            marginBottom: 10,
          }}
        >
          Project roles
        </NativeText>
        <View style={styles.overviewRolesWrap}>
          {/* "+ Add member" Button Linked to ShareProjectModal (Owner / Project admin only) */}
          {canManageProject ? (
          <View
            {...(Platform.OS === "web"
              ? ({
                  onMouseEnter: () => setAddMemberHovered(true),
                  onMouseLeave: () => setAddMemberHovered(false),
                } as any)
              : {})}
          >
            <Pressable
              accessibilityLabel="Add project member"
              onPress={() => setShowShareModal(true)}
              style={({ pressed }) => [
                styles.overviewAddMemberBtn,
                {
                  borderColor:
                    addMemberHovered || pressed ? "#E75246" : "transparent",
                  backgroundColor:
                    addMemberHovered || pressed ? subtleSurface : "transparent",
                },
              ]}
            >
              <View
                style={[
                  styles.overviewAddMemberCircle,
                  {
                    borderColor: addMemberHovered ? "#E75246" : mutedText,
                  },
                ]}
              >
                <Ionicons
                  name="add"
                  size={16}
                  color={addMemberHovered ? "#E75246" : mutedText}
                />
              </View>
              <NativeText
                style={{
                  color: addMemberHovered ? fieldText : mutedText,
                  fontSize: 13,
                  fontWeight: "500",
                }}
              >
                Add member
              </NativeText>
            </Pressable>
          </View>
          ) : null}

          <View
            style={[
              styles.overviewRoleChip,
              { backgroundColor: subtleSurface, borderColor },
            ]}
          >
            <View
              style={[styles.shareMemberAvatar, { backgroundColor: "#F5B4F3" }]}
            >
              <NativeText
                style={{ color: "#1F2937", fontSize: 11, fontWeight: "700" }}
              >
                {owner.initials}
              </NativeText>
            </View>
            <View>
              <NativeText
                style={{ color: fieldText, fontSize: 12.5, fontWeight: "600" }}
              >
                {owner.name}
              </NativeText>
              <NativeText style={{ color: mutedText, fontSize: 11 }}>
                {projectSettings.ownerRole}
              </NativeText>
            </View>
          </View>

          {projectSettings.members.map((member) => (
            <View
              key={`ov-role-${member.id}`}
              style={[
                styles.overviewRoleChip,
                { backgroundColor: subtleSurface, borderColor },
              ]}
            >
              <View
                style={[
                  styles.shareMemberAvatar,
                  { backgroundColor: member.avatarColor || "#93C5FD" },
                ]}
              >
                <NativeText
                  style={{ color: "#1F2937", fontSize: 11, fontWeight: "700" }}
                >
                  {getUserInitials(member.name, member.email)}
                </NativeText>
              </View>
              <View>
                <NativeText
                  style={{
                    color: fieldText,
                    fontSize: 12.5,
                    fontWeight: "600",
                  }}
                >
                  {member.name}
                </NativeText>
                <NativeText style={{ color: mutedText, fontSize: 11 }}>
                  {member.role}
                </NativeText>
              </View>
            </View>
          ))}
        </View>
      </View>

      {showShareModal ? (
        <ShareProjectModal
          autoFocusInvite={canManageProject}
          projectId={projectId}
          projectIconColor={projectIconColor}
          projectSettings={projectSettings}
          themeColors={themeColors}
          canManageProject={canManageProject}
          currentUserRole={currentUserRole}
          projectOwner={projectOwner}
          onUpdateSettings={onUpdateSettings}
          onClose={() => setShowShareModal(false)}
        />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  headerRoot: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 6,
    borderBottomWidth: 1,
    zIndex: 200,
    overflow: "visible",
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    minHeight: 36,
    zIndex: 220,
    overflow: "visible",
  },
  topRowLeft: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  projectIconBadge: {
    width: 28,
    height: 28,
    borderRadius: 7,
    backgroundColor: "#89A8F6",
    alignItems: "center",
    justifyContent: "center",
    marginRight: 4,
  },
  projectTitleBtn: {
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "transparent",
  },
  projectNameInputWrap: {
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: "#E75246",
    overflow: "hidden",
  },
  projectNameInput: {
    fontSize: 17,
    fontWeight: "600",
    paddingHorizontal: 7,
    paddingVertical: 2,
    minWidth: 140,
    maxWidth: 260,
  },
  smallHeaderIconBtn: {
    width: 26,
    height: 26,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  statusTriggerBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    gap: 6,
  },
  statusEmptyCircle: {
    width: 11,
    height: 11,
    borderRadius: 5.5,
    borderWidth: 1.3,
  },
  statusFilledDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
  },
  topRowRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    zIndex: 250,
    overflow: "visible",
  },
  avatarStackBtn: {
    flexDirection: "row",
    alignItems: "center",
  },
  headerAvatarCircle: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  headerAvatarOverlap: {
    marginLeft: -7,
  },
  shareBtnWrapper: {
    position: "relative",
    zIndex: 300,
    overflow: "visible",
  },
  shareBlueBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  shareTooltipContainer: {
    position: "absolute",
    top: 34,
    right: 0,
    width: 220,
    zIndex: 9999,
    elevation: 20,
    alignItems: "flex-end",
  },
  shareTooltipArrow: {
    width: 10,
    height: 10,
    backgroundColor: "#262629",
    transform: [{ rotate: "45deg" }],
    marginRight: 30,
    marginBottom: -5,
    zIndex: 2,
  },
  shareTooltipCard: {
    width: "100%",
    backgroundColor: "#262629",
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 11,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 14,
    elevation: 18,
  },
  shareTooltipTitle: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "600",
  },
  shareTooltipDivider: {
    height: 1,
    backgroundColor: "rgba(255, 255, 255, 0.22)",
    marginVertical: 8,
  },
  shareTooltipBody: {
    color: "#E5E7EB",
    fontSize: 12,
    lineHeight: 17,
  },
  tabsBarScroll: {
    marginTop: 6,
    zIndex: 10,
  },
  tabsBarContent: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingBottom: 2,
  },
  viewTabPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 6,
  },
  popoverModalRoot: {
    flex: 1,
    position: "relative",
  },
  popoverModalBackdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  anchoredPopoverCard: {
    position: "absolute",
    width: 204,
    borderRadius: 8,
    borderWidth: 1,
    paddingVertical: 5,
    zIndex: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 16,
  },
  popoverActionRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  shareModalRoot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  shareModalBackdrop: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "rgba(0, 0, 0, 0.45)",
  },
  shareModalCard: {
    borderRadius: 12,
    borderWidth: 1,
    zIndex: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.28,
    shadowRadius: 28,
    elevation: 24,
    overflow: "hidden",
  },
  shareModalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 15,
    borderBottomWidth: 1,
  },
  shareModalHeaderActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  shareModalIconBtn: {
    width: 28,
    height: 28,
    borderRadius: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  shareModalBodyScroll: {
    flexGrow: 0,
  },
  shareModalBodyContent: {
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  shareInviteRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  shareInviteInputBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 7,
    paddingLeft: 10,
    paddingRight: 6,
    minHeight: 36,
  },
  shareInviteTextInput: {
    flex: 1,
    fontSize: 12.5,
    paddingVertical: 6,
  },
  shareInlineRoleBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 5,
  },
  shareInviteSubmitBtn: {
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 7,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  shareNotifyCheckboxRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 10,
    gap: 8,
  },
  shareCheckboxBox: {
    width: 15,
    height: 15,
    borderRadius: 3.5,
    borderWidth: 1.3,
    alignItems: "center",
    justifyContent: "center",
  },
  shareSectionDivider: {
    height: 1,
    marginVertical: 16,
  },
  shareAccessSelectBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 7,
    borderWidth: 1,
    paddingHorizontal: 12,
    height: 38,
  },
  shareAccessLeft: {
    flexDirection: "row",
    alignItems: "center",
  },
  shareDropdownDismissLayer: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 50,
  },
  shareDropdownMenuOverlay: {
    position: "absolute",
    borderRadius: 8,
    borderWidth: 1,
    paddingVertical: 4,
    zIndex: 60,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.24,
    shadowRadius: 18,
    elevation: 28,
  },
  shareDropdownItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  shareAccessOptionRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  shareWhoHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  shareNotifInfoBox: {
    borderRadius: 7,
    borderWidth: 1,
    padding: 10,
    marginBottom: 12,
  },
  shareMemberRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 7,
    gap: 10,
  },
  shareMemberAvatar: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  shareMemberTextCol: {
    flex: 1,
    minWidth: 0,
  },
  shareMemberRoleBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 5,
  },
  shareModalFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  shareCopyLinkBtn: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 7,
    borderWidth: 1,
  },
  overviewScrollContent: {
    padding: 20,
    alignItems: "center",
  },
  overviewCard: {
    width: "100%",
    maxWidth: 780,
    borderRadius: 12,
    borderWidth: 1,
    padding: 20,
  },
  overviewHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  overviewPrimaryAddBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#E75246",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 7,
  },
  overviewDescBox: {
    borderRadius: 8,
    borderWidth: 1,
    padding: 12,
  },
  overviewDescInput: {
    borderRadius: 8,
    borderWidth: 1.5,
    padding: 12,
    minHeight: 72,
    fontSize: 13,
    textAlignVertical: "top",
  },
  overviewStatsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 16,
  },
  overviewStatTile: {
    flex: 1,
    minWidth: 130,
    borderRadius: 8,
    borderWidth: 1,
    padding: 12,
  },
  overviewRolesWrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
  },
  overviewAddMemberBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  overviewAddMemberCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.3,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
  },
  overviewRoleChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
});
