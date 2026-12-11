import {
  Firestore,
  addDoc,
  arrayUnion,
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
} from "firebase/firestore";
import {
  ExtraProjectItem,
  ProjectInvitationItem,
  ProjectMemberItem,
  ProjectMemberRole,
  ProjectSettingsState,
  TaskItem,
} from "../types/taskTypes";
import { normalizeEmail, resolveTaskProjectId } from "./projectAccess";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const INVITE_AVATAR_PALETTE = [
  "#60A5FA",
  "#34D399",
  "#F59E0B",
  "#A78BFA",
  "#F472B6",
  "#38BDF8",
];

export type RegisteredFirestoreUser = {
  uid: string;
  email: string;
  displayName: string;
};

/**
 * Verifies that an email belongs to an account registered and stored
 * in the Firestore `users` collection.
 */
export async function findRegisteredUserByEmail(
  db: Firestore,
  rawEmail: string
): Promise<RegisteredFirestoreUser | null> {
  const trimmed = rawEmail.trim();
  const normalized = normalizeEmail(trimmed);
  if (!normalized || !EMAIL_REGEX.test(normalized)) {
    return null;
  }

  const usersCol = collection(db, "users");
  const lowerSnap = await getDocs(
    query(usersCol, where("email", "==", normalized))
  );

  let matchedDoc = lowerSnap.docs[0];
  if (!matchedDoc && trimmed !== normalized) {
    const exactSnap = await getDocs(
      query(usersCol, where("email", "==", trimmed))
    );
    matchedDoc = exactSnap.docs[0];
  }

  if (!matchedDoc) {
    return null;
  }

  const data = matchedDoc.data() as {
    email?: string;
    displayName?: string;
  };
  const resolvedEmail = normalizeEmail(data.email || normalized);
  const resolvedName =
    (typeof data.displayName === "string" && data.displayName.trim()) ||
    resolvedEmail.split("@")[0] ||
    "User";

  return {
    uid: matchedDoc.id,
    email: resolvedEmail,
    displayName: resolvedName,
  };
}

export type SendProjectInvitationResult =
  | {
      ok: true;
      invitation: ProjectInvitationItem;
      member: ProjectMemberItem;
    }
  | {
      ok: false;
      error: string;
    };

export async function sendProjectInvitation(
  db: Firestore,
  input: {
    targetEmail: string;
    role: ProjectMemberRole;
    projectId: string;
    projectName: string;
    projectDescription?: string;
    projectIconColor?: string;
    ownerUid: string;
    ownerName: string;
    ownerEmail: string;
    existingMembers: ProjectMemberItem[];
  }
): Promise<SendProjectInvitationResult> {
  const trimmed = input.targetEmail.trim();
  const normalized = normalizeEmail(trimmed);

  if (!trimmed || !EMAIL_REGEX.test(normalized)) {
    return {
      ok: false,
      error: "Please enter a valid registered user email address.",
    };
  }

  if (normalized === normalizeEmail(input.ownerEmail)) {
    return {
      ok: false,
      error: "You are already the owner of this project.",
    };
  }

  const alreadyListed = input.existingMembers.find(
    (m) => normalizeEmail(m.email) === normalized
  );
  if (alreadyListed) {
    return {
      ok: false,
      error:
        alreadyListed.inviteStatus === "pending"
          ? `An invitation has already been sent to ${normalized}.`
          : `${normalized} is already a member of this project.`,
    };
  }

  const registeredUser = await findRegisteredUserByEmail(db, trimmed);
  if (!registeredUser) {
    return {
      ok: false,
      error: `No registered account found for "${trimmed}". Only registered users stored in Firestore can join this project.`,
    };
  }

  if (registeredUser.uid === input.ownerUid) {
    return {
      ok: false,
      error: "You are already the owner of this project.",
    };
  }

  // Prevent duplicate pending invites in Firestore
  const existingInvitesSnap = await getDocs(
    query(
      collection(db, "ProjectInvitation"),
      where("receiverUid", "==", registeredUser.uid)
    )
  );
  const hasPendingDuplicate = existingInvitesSnap.docs.some((d) => {
    const data = d.data() as Partial<ProjectInvitationItem>;
    return (
      data.projectId === input.projectId &&
      data.ownerUid === input.ownerUid &&
      data.status === "pending"
    );
  });
  if (hasPendingDuplicate) {
    return {
      ok: false,
      error: `A pending invitation for ${registeredUser.email} already exists.`,
    };
  }

  const now = Date.now();
  const invitePayload: Omit<ProjectInvitationItem, "id"> = {
    projectId: input.projectId,
    projectName: input.projectName || "Personal to-dos",
    projectDescription: input.projectDescription || "",
    projectIconColor: input.projectIconColor || "#89A8F6",
    ownerUid: input.ownerUid,
    ownerName: input.ownerName || "Project owner",
    ownerEmail: normalizeEmail(input.ownerEmail),
    receiverUid: registeredUser.uid,
    receiverEmail: registeredUser.email,
    receiverName: registeredUser.displayName,
    role: input.role,
    status: "pending",
    createdAt: now,
  };

  const docRef = await addDoc(
    collection(db, "ProjectInvitation"),
    invitePayload
  );

  const invitation: ProjectInvitationItem = {
    id: docRef.id,
    ...invitePayload,
  };

  const nextColor =
    INVITE_AVATAR_PALETTE[
      (input.existingMembers.length + 1) % INVITE_AVATAR_PALETTE.length
    ];

  const member: ProjectMemberItem = {
    id: `member_${registeredUser.uid}`,
    uid: registeredUser.uid,
    name: registeredUser.displayName,
    email: registeredUser.email,
    role: input.role,
    avatarColor: nextColor,
    inviteStatus: "pending",
  };

  return { ok: true, invitation, member };
}

/**
 * Real-time listener for all project invitations addressed to the current user.
 */
export function subscribeToIncomingInvitations(
  db: Firestore,
  receiverUid: string,
  onUpdate: (items: ProjectInvitationItem[]) => void
): () => void {
  if (!receiverUid) {
    onUpdate([]);
    return () => {};
  }

  const q = query(
    collection(db, "ProjectInvitation"),
    where("receiverUid", "==", receiverUid)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: ProjectInvitationItem[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ProjectInvitationItem, "id">),
      }));
      items.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
      onUpdate(items);
    },
    (error) => {
      console.warn("Failed to listen to ProjectInvitation:", error);
    }
  );
}

/**
 * Accepts or declines a pending project invitation.
 * Re-verifies the responder exists in Firestore `users` before allowing them to join.
 */
export async function respondToProjectInvitation(
  db: Firestore,
  invite: ProjectInvitationItem,
  decision: "accepted" | "declined",
  responderUid: string,
  defaultProjectId: string
): Promise<{ ok: boolean; error?: string }> {
  if (!responderUid || responderUid !== invite.receiverUid) {
    return {
      ok: false,
      error: "Only the invited user can respond to this invitation.",
    };
  }

  if (decision === "accepted") {
    const userDocSnap = await getDoc(doc(db, "users", responderUid));
    if (!userDocSnap.exists()) {
      return {
        ok: false,
        error:
          "Your account profile was not found in Firestore users. Only registered users can join projects.",
      };
    }
  }

  const now = Date.now();
  await updateDoc(doc(db, "ProjectInvitation", invite.id), {
    status: decision,
    respondedAt: now,
  });

  // Update owner's TaskProject member list
  try {
    const ownerProjectRef = doc(db, "TaskProject", invite.ownerUid);
    const ownerProjectSnap = await getDoc(ownerProjectRef);
    const ownerData = (
      ownerProjectSnap.exists() ? ownerProjectSnap.data() : {}
    ) as Partial<ProjectSettingsState>;

    const normalizedReceiverEmail = normalizeEmail(invite.receiverEmail);

    const updateMemberList = (
      current: ProjectMemberItem[] | undefined
    ): ProjectMemberItem[] => {
      const list = Array.isArray(current) ? [...current] : [];
      if (decision === "declined") {
        return list.filter(
          (m) => normalizeEmail(m.email) !== normalizedReceiverEmail
        );
      }

      const idx = list.findIndex(
        (m) => normalizeEmail(m.email) === normalizedReceiverEmail
      );
      if (idx >= 0) {
        list[idx] = {
          ...list[idx],
          uid: invite.receiverUid,
          name: invite.receiverName || list[idx].name,
          role: invite.role,
          inviteStatus: "accepted",
        };
        return list;
      }
      return [
        ...list,
        {
          id: `member_${invite.receiverUid}`,
          uid: invite.receiverUid,
          name: invite.receiverName,
          email: normalizedReceiverEmail,
          role: invite.role,
          avatarColor:
            INVITE_AVATAR_PALETTE[list.length % INVITE_AVATAR_PALETTE.length],
          inviteStatus: "accepted",
        },
      ];
    };

    if (invite.projectId === defaultProjectId) {
      await setDoc(
        ownerProjectRef,
        {
          members: updateMemberList(ownerData.members),
          updatedDate: now,
        },
        { merge: true }
      );
    } else {
      const existingExtras: ExtraProjectItem[] = Array.isArray(
        ownerData.extraProjects
      )
        ? ownerData.extraProjects
        : [];
      const foundExisting = existingExtras.some(
        (ep) => ep.id === invite.projectId
      );
      if (foundExisting) {
        const updatedExtras: ExtraProjectItem[] = existingExtras.map((ep) =>
          ep.id === invite.projectId
            ? {
                ...ep,
                members: updateMemberList(ep.members),
                updatedDate: now,
              }
            : ep
        );
        await setDoc(
          ownerProjectRef,
          {
            extraProjects: updatedExtras,
            updatedDate: now,
          },
          { merge: true }
        );
      } else if (decision === "accepted") {
        const restoredProject: ExtraProjectItem = {
          id: invite.projectId,
          name: invite.projectName || "Project",
          description: invite.projectDescription || "",
          iconColor: invite.projectIconColor || "#89A8F6",
          isFavorite: false,
          members: updateMemberList([]),
          updatedDate: now,
        };
        await setDoc(
          ownerProjectRef,
          {
            extraProjects: [...existingExtras, restoredProject],
            updatedDate: now,
          },
          { merge: true }
        );
      }
    }
  } catch (error) {
    console.warn("Failed to update owner TaskProject on invite response:", error);
  }

  // On acceptance, grant task visibility by adding receiver's email to project tasks
  if (decision === "accepted") {
    try {
      const normalizedReceiverEmail = normalizeEmail(invite.receiverEmail);
      const tasksCol = collection(db, "Task");
      const [ownerSnap, creatorSnap] = await Promise.all([
        getDocs(query(tasksCol, where("projectOwnerId", "==", invite.ownerUid))),
        getDocs(
          query(
            tasksCol,
            where("CreatedUser.CreatedUserId", "==", invite.ownerUid)
          )
        ),
      ]);

      const taskMap = new Map<string, TaskItem>();
      [...ownerSnap.docs, ...creatorSnap.docs].forEach((d) => {
        if (!taskMap.has(d.id)) {
          taskMap.set(d.id, {
            key: d.id,
            ...(d.data() as Omit<TaskItem, "key">),
          });
        }
      });

      const projectTasks = Array.from(taskMap.values()).filter(
        (t) => resolveTaskProjectId(t, defaultProjectId) === invite.projectId
      );

      await Promise.all(
        projectTasks.map((t) =>
          updateDoc(doc(db, "Task", t.key), {
            projectId: invite.projectId,
            projectOwnerId: t.projectOwnerId || invite.ownerUid,
            memberEmails: arrayUnion(normalizedReceiverEmail),
          }).catch((err) => {
            console.warn("Failed to grant task access on invite accept:", t.key, err);
          })
        )
      );
    } catch (error) {
      console.warn("Failed to sync project tasks on invite accept:", error);
    }
  }

  return { ok: true };
}

/**
 * Keeps accepted/pending ProjectInvitation documents synced when the project owner
 * changes a member's role or removes them from the project.
 */
export async function syncMemberRolesToInvitations(
  db: Firestore,
  ownerUid: string,
  projectId: string,
  nextMembers: ProjectMemberItem[]
): Promise<void> {
  if (!ownerUid || !projectId) return;
  try {
    const snap = await getDocs(
      query(
        collection(db, "ProjectInvitation"),
        where("ownerUid", "==", ownerUid)
      )
    );
    const memberByEmail = new Map<string, ProjectMemberItem>();
    nextMembers.forEach((m) => {
      const em = normalizeEmail(m.email);
      if (em) memberByEmail.set(em, m);
    });

    await Promise.all(
      snap.docs.map(async (d) => {
        const data = d.data() as Partial<ProjectInvitationItem>;
        if (data.projectId !== projectId) return;
        const em = normalizeEmail(data.receiverEmail);
        const matched = memberByEmail.get(em);

        if (!matched) {
          if (data.status === "pending" || data.status === "accepted") {
            await updateDoc(doc(db, "ProjectInvitation", d.id), {
              status: "declined",
              respondedAt: Date.now(),
            }).catch(() => {});
          }
          return;
        }

        if (matched.role && data.role !== matched.role) {
          await updateDoc(doc(db, "ProjectInvitation", d.id), {
            role: matched.role,
          }).catch(() => {});
        }
      })
    );
  } catch (error) {
    console.warn("Failed to sync member roles to invitations:", error);
  }
}

/**
 * Declines every pending or accepted invitation for a project, so members lose access
 * and reconcileMissingOwnedProjects does not restore it. Throws if any update fails.
 */
export async function revokeProjectInvitations(
  db: Firestore,
  ownerUid: string,
  projectId: string
): Promise<void> {
  if (!ownerUid || !projectId) return;
  const snap = await getDocs(
    query(
      collection(db, "ProjectInvitation"),
      where("ownerUid", "==", ownerUid)
    )
  );
  const respondedAt = Date.now();
  await Promise.all(
    snap.docs
      .filter((d) => {
        const data = d.data() as Partial<ProjectInvitationItem>;
        return (
          data.projectId === projectId &&
          (data.status === "pending" || data.status === "accepted")
        );
      })
      .map((d) =>
        updateDoc(doc(db, "ProjectInvitation", d.id), {
          status: "declined",
          respondedAt,
        })
      )
  );
}

/**
 * Checks active outgoing invitations owned by `ownerUid` and restores any non-primary
 * project missing from `TaskProject/{ownerUid}.extraProjects` (along with its active
 * invited members). Returns the merged list if recovery ran, or null otherwise.
 */
export async function reconcileMissingOwnedProjects(
  db: Firestore,
  ownerUid: string,
  existingExtras: ExtraProjectItem[],
  defaultProjectId: string
): Promise<ExtraProjectItem[] | null> {
  if (!ownerUid) return null;
  try {
    const snap = await getDocs(
      query(
        collection(db, "ProjectInvitation"),
        where("ownerUid", "==", ownerUid)
      )
    );
    if (snap.empty) return null;

    const existingIds = new Set(existingExtras.map((ep) => ep.id));
    const missingByProjectId = new Map<
      string,
      {
        name: string;
        description: string;
        iconColor: string;
        updatedDate: number;
        membersByEmail: Map<string, ProjectMemberItem>;
      }
    >();

    snap.docs.forEach((d) => {
      const data = d.data() as Partial<ProjectInvitationItem>;
      const projectId = (data.projectId ?? "").trim();
      if (
        !projectId ||
        projectId === defaultProjectId ||
        existingIds.has(projectId)
      ) {
        return;
      }
      if (data.status !== "accepted" && data.status !== "pending") {
        return;
      }

      const ts = data.respondedAt || data.createdAt || Date.now();
      let entry = missingByProjectId.get(projectId);
      if (!entry) {
        entry = {
          name: data.projectName || "Shared project",
          description: data.projectDescription || "",
          iconColor: data.projectIconColor || "#89A8F6",
          updatedDate: ts,
          membersByEmail: new Map(),
        };
        missingByProjectId.set(projectId, entry);
      } else if (ts > entry.updatedDate) {
        entry.updatedDate = ts;
        if (data.projectName) entry.name = data.projectName;
        if (data.projectDescription)
          entry.description = data.projectDescription;
        if (data.projectIconColor) entry.iconColor = data.projectIconColor;
      }

      const email = normalizeEmail(data.receiverEmail);
      if (email) {
        const prevMember = entry.membersByEmail.get(email);
        if (
          !prevMember ||
          (prevMember.inviteStatus === "pending" && data.status === "accepted")
        ) {
          entry.membersByEmail.set(email, {
            id: `member_${data.receiverUid || email}`,
            uid: data.receiverUid,
            name: data.receiverName || email.split("@")[0] || "Member",
            email,
            role: data.role || "Viewer",
            avatarColor:
              INVITE_AVATAR_PALETTE[
                entry.membersByEmail.size % INVITE_AVATAR_PALETTE.length
              ],
            inviteStatus: data.status,
          });
        }
      }
    });

    if (missingByProjectId.size === 0) return null;

    const ownerProjectRef = doc(db, "TaskProject", ownerUid);
    const latestSnap = await getDoc(ownerProjectRef);
    const latestData = (
      latestSnap.exists() ? latestSnap.data() : {}
    ) as Partial<ProjectSettingsState>;
    const latestExtras: ExtraProjectItem[] = Array.isArray(
      latestData.extraProjects
    )
      ? latestData.extraProjects
      : existingExtras;
    const latestIds = new Set(latestExtras.map((ep) => ep.id));

    const toAdd: ExtraProjectItem[] = [];
    missingByProjectId.forEach((entry, projectId) => {
      if (latestIds.has(projectId)) return;
      toAdd.push({
        id: projectId,
        name: entry.name,
        description: entry.description,
        iconColor: entry.iconColor,
        isFavorite: false,
        members: Array.from(entry.membersByEmail.values()),
        updatedDate: entry.updatedDate,
      });
    });

    if (toAdd.length === 0) return null;

    const mergedExtras = [...latestExtras, ...toAdd];
    await setDoc(
      ownerProjectRef,
      {
        extraProjects: mergedExtras,
        updatedDate: Date.now(),
      },
      { merge: true }
    );
    return mergedExtras;
  } catch (error) {
    console.warn("Failed to reconcile missing owned projects:", error);
    return null;
  }
}
