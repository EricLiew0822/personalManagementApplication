export interface TaskStep {
  id: string;
  title: string;
  completed: boolean;
}

export interface TaskAttachment {
  id: string;
  name: string;
  url: string;
  mimeType: string;
  fileTypeLabel: string;
  size?: number;
}

export interface TaskComment {
  id: string;
  commentText: string;
  CreatedUserId: string;
  CreatedUserName: string;
  createdAt: number;
}

export type TaskAddPrefill = {
  dueDate?: string;
  title?: string;
  description?: string;
  priority?: string;
  effort?: string;
  estimatedMinutes?: number;
  category?: string;
  dueTime?: string;
  status?: string;
  recurrence?: string;
  recurrenceDays?: number[];
  steps?: TaskStep[];
};

export type TaskItem = {
  key: string;
  taskTitle?: string;
  taskDescription?: string;
  steps?: TaskStep[];
  category?: string;
  priority?: string;
  status?: string;
  recurrence?: string;
  recurrenceDays?: number[];
  taskStartDate?: string;
  startTime?: string;
  dueDate?: string;
  dueTime?: string;
  reminderTime?: string;
  effort?: string;
  estimatedMinutes?: number;
  progressPercent?: number;
  attachmentURL?: string;
  attachmentName?: string;
  attachmentType?: string;
  attachments?: TaskAttachment[];
  startDate?: number;
  updatedDate?: number;
  calendarOrder?: number;
  comments?: TaskComment[];
  projectId?: string;
  projectOwnerId?: string;
  memberEmails?: string[];
  CreatedUser?: {
    CreatedUserId?: string;
    CreatedUserName?: string;
    CreatedUserPhoto?: string | null;
  };
};

export type TaskThemeColors = {
  isDarkmode: boolean;
  pageBackground: string;
  cardSurface: string;
  subtleSurface: string;
  borderColor: string;
  fieldText: string;
  mutedText: string;
};

export type ProjectAccessScope = "workspace" | "private";

export type ProjectMemberRole =
  | "Project admin"
  | "Editor"
  | "Commenter"
  | "Viewer";

export type ProjectMemberItem = {
  id: string;
  uid?: string;
  name: string;
  email: string;
  role: ProjectMemberRole;
  avatarColor: string;
  inviteStatus?: "pending" | "accepted";
};

export type ProjectInvitationStatus = "pending" | "accepted" | "declined";

export type ProjectInvitationItem = {
  id: string;
  projectId: string;
  projectName: string;
  projectDescription?: string;
  projectIconColor?: string;
  ownerUid: string;
  ownerName: string;
  ownerEmail: string;
  receiverUid: string;
  receiverEmail: string;
  receiverName: string;
  role: ProjectMemberRole;
  status: ProjectInvitationStatus;
  createdAt: number;
  respondedAt?: number;
};

export type MentionCandidate = {
  uid?: string;
  name: string;
  email: string;
};

export type TaskMentionNotificationItem = {
  id: string;
  taskKey: string;
  taskTitle: string;
  projectId: string;
  commentId: string;
  commentText: string;
  senderUid: string;
  senderName: string;
  senderEmail: string;
  receiverUid: string;
  receiverEmail: string;
  receiverName: string;
  read: boolean;
  createdAt: number;
};

export type ExtraProjectItem = {
  id: string;
  name: string;
  description: string;
  iconColor: string;
  isFavorite: boolean;
  members?: ProjectMemberItem[];
  updatedDate: number;
};

export type ProjectSettingsState = {
  projectName: string;
  projectDescription: string;
  isFavorite: boolean;
  accessScope: ProjectAccessScope;
  notifyOnTaskAdd: boolean;
  collaboratorRole: ProjectMemberRole;
  workspaceRole: ProjectMemberRole;
  ownerRole: ProjectMemberRole;
  members: ProjectMemberItem[];
  extraProjects?: ExtraProjectItem[];
  readInboxIds?: string[];
  inboxClearedBeforeMs?: number;
  notificationsEnabled?: boolean;
  updatedDate?: number;
};
