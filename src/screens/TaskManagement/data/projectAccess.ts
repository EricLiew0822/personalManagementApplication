import {
  Firestore,
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  updateDoc,
  where,
} from "firebase/firestore";
import {
  ProjectInvitationItem,
  ProjectMemberItem,
  ProjectMemberRole,
  TaskItem,
} from "../types/taskTypes";

export type ProjectRolePermissions = {
  role: ProjectMemberRole;
  isOwner: boolean;
  canManageProject: boolean;
  canEditTasks: boolean;
  canComment: boolean;
};

/**
 * Single source of truth for project role permissions:
 * - Project admin (Owner only): full project settings, member/role management, task editing & commenting.
 * - Editor: can create, edit, complete, delete tasks and comment; CANNOT edit project settings/permissions.
 * - Commenter: can view tasks and post comments; CANNOT create, edit, complete, or delete tasks or project settings.
 * - Viewer: strictly read-only; CANNOT comment, edit tasks, or edit project settings.
 */
export function getProjectRolePermissions(
  role: ProjectMemberRole | undefined,
  isOwner: boolean
): ProjectRolePermissions {
  if (isOwner) {
    return {
      role: "Project admin",
      isOwner: true,
      canManageProject: true,
      canEditTasks: true,
      canComment: true,
    };
  }

  const effectiveRole: ProjectMemberRole =
    role === "Project admin"
      ? "Editor"
      : role === "Editor" || role === "Commenter" || role === "Viewer"
      ? role
      : "Viewer";

  return {
    role: effectiveRole,
    isOwner: false,
    canManageProject: false,
    canEditTasks: effectiveRole === "Editor",
    canComment: effectiveRole === "Editor" || effectiveRole === "Commenter",
  };
}

export function resolveUserPermissionsForTask(
  task: TaskItem,
  currentUserUid: string | null | undefined,
  acceptedInvitations: ProjectInvitationItem[],
  defaultProjectId: string
): ProjectRolePermissions {
  if (!currentUserUid) {
    return getProjectRolePermissions("Viewer", false);
  }

  const taskProjectOwner = task.projectOwnerId || task.CreatedUser?.CreatedUserId;
  if (!taskProjectOwner || taskProjectOwner === currentUserUid) {
    return getProjectRolePermissions("Project admin", true);
  }

  const taskProjectId = resolveTaskProjectId(task, defaultProjectId);
  const matchingInvite = acceptedInvitations.find(
    (inv) =>
      inv.status === "accepted" &&
      inv.ownerUid === taskProjectOwner &&
      inv.projectId === taskProjectId
  );

  if (matchingInvite) {
    return getProjectRolePermissions(matchingInvite.role, false);
  }

  // Fallback if user created the task inside a shared project
  if (task.CreatedUser?.CreatedUserId === currentUserUid) {
    return getProjectRolePermissions("Editor", false);
  }

  return getProjectRolePermissions("Viewer", false);
}

export function normalizeEmail(email?: string | null): string {
  return (email ?? "").trim().toLowerCase();
}

export function collectProjectMemberEmails(
  ownerEmail?: string | null,
  members?: ProjectMemberItem[]
): string[] {
  const emailSet = new Set<string>();
  const normalizedOwner = normalizeEmail(ownerEmail);
  if (normalizedOwner) {
    emailSet.add(normalizedOwner);
  }
  if (Array.isArray(members)) {
    members.forEach((m) => {
      if (m?.inviteStatus === "pending") return;
      const normalized = normalizeEmail(m?.email);
      if (normalized) {
        emailSet.add(normalized);
      }
    });
  }
  return Array.from(emailSet);
}

export function resolveTaskProjectId(
  task: TaskItem,
  defaultProjectId: string
): string {
  const raw = (task.projectId ?? "").trim();
  return raw || defaultProjectId;
}

export function canUserAccessTask(
  task: TaskItem,
  currentUserUid?: string | null,
  currentUserEmail?: string | null
): boolean {
  if (!currentUserUid) return false;
  if (task.CreatedUser?.CreatedUserId === currentUserUid) return true;
  if (task.projectOwnerId && task.projectOwnerId === currentUserUid) return true;

  const normalizedEmail = normalizeEmail(currentUserEmail);
  if (!normalizedEmail) return false;

  if (Array.isArray(task.memberEmails)) {
    return task.memberEmails.some(
      (entry) => normalizeEmail(entry) === normalizedEmail
    );
  }

  return false;
}

export async function fetchAccessibleTasksForUser(
  db: Firestore,
  currentUserUid: string,
  currentUserEmail?: string | null
): Promise<TaskItem[]> {
  if (!currentUserUid) return [];

  const tasksCol = collection(db, "Task");
  const normalizedEmail = normalizeEmail(currentUserEmail);

  const queries = [
    query(tasksCol, where("CreatedUser.CreatedUserId", "==", currentUserUid)),
    query(tasksCol, where("projectOwnerId", "==", currentUserUid)),
  ];

  if (normalizedEmail) {
    queries.push(
      query(tasksCol, where("memberEmails", "array-contains", normalizedEmail))
    );
  }

  const snapshots = await Promise.all(queries.map((q) => getDocs(q)));
  const merged = new Map<string, TaskItem>();

  snapshots.forEach((snap) => {
    snap.docs.forEach((document) => {
      if (merged.has(document.id)) return;
      const item: TaskItem = {
        key: document.id,
        ...(document.data() as Omit<TaskItem, "key">),
      };
      if (canUserAccessTask(item, currentUserUid, normalizedEmail)) {
        merged.set(document.id, item);
      }
    });
  });

  const data = Array.from(merged.values());
  data.sort((a, b) => (b.updatedDate ?? 0) - (a.updatedDate ?? 0));
  return data;
}

/**
 * Real-time multi-user `onSnapshot` subscription for all tasks accessible to the signed-in user
 * (owned/created tasks + tasks from projects where the user is an accepted member).
 */
export function subscribeToAccessibleTasksForUser(
  db: Firestore,
  currentUserUid: string,
  currentUserEmail: string | null | undefined,
  onUpdate: (tasks: TaskItem[]) => void,
  onError?: (error: Error) => void
): () => void {
  if (!currentUserUid) {
    onUpdate([]);
    return () => {};
  }

  const tasksCol = collection(db, "Task");
  const normalizedEmail = normalizeEmail(currentUserEmail);

  const queries = [
    query(tasksCol, where("CreatedUser.CreatedUserId", "==", currentUserUid)),
    query(tasksCol, where("projectOwnerId", "==", currentUserUid)),
  ];

  if (normalizedEmail) {
    queries.push(
      query(tasksCol, where("memberEmails", "array-contains", normalizedEmail))
    );
  }

  const buckets: Map<string, TaskItem>[] = queries.map(() => new Map());
  const readyFlags: boolean[] = queries.map(() => false);

  const emitMerged = () => {
    const merged = new Map<string, TaskItem>();
    buckets.forEach((bucket) => {
      bucket.forEach((task, id) => {
        if (
          !merged.has(id) &&
          canUserAccessTask(task, currentUserUid, normalizedEmail)
        ) {
          merged.set(id, task);
        }
      });
    });

    const data = Array.from(merged.values());
    data.sort((a, b) => (b.updatedDate ?? 0) - (a.updatedDate ?? 0));
    onUpdate(data);
  };

  const unsubscribers = queries.map((q, idx) =>
    onSnapshot(
      q,
      (snap) => {
        const nextBucket = new Map<string, TaskItem>();
        snap.docs.forEach((document) => {
          const item: TaskItem = {
            key: document.id,
            ...(document.data() as Omit<TaskItem, "key">),
          };
          if (canUserAccessTask(item, currentUserUid, normalizedEmail)) {
            nextBucket.set(document.id, item);
          }
        });
        buckets[idx] = nextBucket;
        readyFlags[idx] = true;
        if (readyFlags.every(Boolean)) {
          emitMerged();
        }
      },
      (error) => {
        console.warn("Task onSnapshot listener error:", error);
        onError?.(error);
      }
    )
  );

  return () => {
    unsubscribers.forEach((unsub) => {
      try {
        unsub();
      } catch {
        // Ignore cleanup errors
      }
    });
  };
}

export async function syncProjectMemberEmailsToTasks(
  db: Firestore,
  tasks: TaskItem[],
  projectId: string,
  ownerUid: string,
  defaultProjectId: string,
  memberEmails: string[]
): Promise<void> {
  if (!ownerUid || !projectId) return;

  const normalizedTargetEmails = Array.from(
    new Set(memberEmails.map((e) => normalizeEmail(e)).filter(Boolean))
  );

  const matchingTasks = tasks.filter((task) => {
    const isOwner =
      task.projectOwnerId === ownerUid ||
      task.CreatedUser?.CreatedUserId === ownerUid;
    if (!isOwner) return false;
    return resolveTaskProjectId(task, defaultProjectId) === projectId;
  });

  if (matchingTasks.length === 0) return;

  await Promise.all(
    matchingTasks.map((task) =>
      updateDoc(doc(db, "Task", task.key), {
        projectId,
        projectOwnerId: task.projectOwnerId || ownerUid,
        memberEmails: normalizedTargetEmails,
      }).catch((error) => {
        console.warn("Failed to sync memberEmails for task:", task.key, error);
      })
    )
  );
}
