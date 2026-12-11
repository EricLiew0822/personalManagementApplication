import {
  Firestore,
  addDoc,
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  updateDoc,
  where,
} from "firebase/firestore";
import {
  MentionCandidate,
  TaskMentionNotificationItem,
} from "../types/taskTypes";
import { normalizeEmail } from "./projectAccess";
import { findRegisteredUserByEmail } from "./projectInvitations";

/**
 * Matches `@name` or `@email` mentions in a comment against project teammates.
 * Also supports raw `@user@domain.com` tokens if typed directly.
 */
export function extractMentionedCandidates(
  commentText: string,
  candidates: MentionCandidate[]
): MentionCandidate[] {
  const lowerText = commentText.toLowerCase();
  if (!lowerText.includes("@")) return [];

  const matchedByKey = new Map<string, MentionCandidate>();

  candidates.forEach((cand) => {
    const cleanName = (cand.name || "").trim().toLowerCase();
    const cleanEmail = normalizeEmail(cand.email);
    const emailPrefix = cleanEmail ? cleanEmail.split("@")[0] : "";

    const matchesName = Boolean(cleanName && lowerText.includes(`@${cleanName}`));
    const matchesEmail = Boolean(
      cleanEmail && lowerText.includes(`@${cleanEmail}`)
    );
    const matchesPrefix = Boolean(
      emailPrefix && lowerText.includes(`@${emailPrefix}`)
    );

    if (matchesName || matchesEmail || matchesPrefix) {
      const dedupeKey = cand.uid || cleanEmail || cleanName;
      if (dedupeKey && !matchedByKey.has(dedupeKey)) {
        matchedByKey.set(dedupeKey, cand);
      }
    }
  });

  // Also detect directly typed `@someone@domain.com` tokens
  const emailMentionMatches = commentText.match(/@([^\s@]+@[^\s@]+\.[^\s@]+)/g);
  if (emailMentionMatches) {
    emailMentionMatches.forEach((rawToken) => {
      const em = normalizeEmail(rawToken.slice(1));
      if (!em) return;
      const alreadyFound = Array.from(matchedByKey.values()).some(
        (c) => normalizeEmail(c.email) === em
      );
      if (!alreadyFound) {
        matchedByKey.set(em, {
          name: em.split("@")[0] || em,
          email: em,
        });
      }
    });
  }

  return Array.from(matchedByKey.values());
}

/**
 * Creates real-time `TaskMention` documents in Firestore for every `@mentioned` user
 * so their Inbox and Expo notification banner trigger immediately.
 */
export async function dispatchCommentMentionNotifications(
  db: Firestore,
  input: {
    taskKey: string;
    taskTitle: string;
    projectId: string;
    commentId: string;
    commentText: string;
    senderUid: string;
    senderName: string;
    senderEmail: string;
    candidates: MentionCandidate[];
  }
): Promise<number> {
  const matched = extractMentionedCandidates(input.commentText, input.candidates);
  if (matched.length === 0) return 0;

  const now = Date.now();
  const notifiedUids = new Set<string>();
  let createdCount = 0;

  for (const target of matched) {
    try {
      let receiverUid = (target.uid || "").trim();
      let receiverEmail = normalizeEmail(target.email);
      let receiverName = (target.name || "").trim();

      if (!receiverUid && receiverEmail) {
        const reg = await findRegisteredUserByEmail(db, receiverEmail);
        if (reg) {
          receiverUid = reg.uid;
          receiverEmail = reg.email;
          receiverName = receiverName || reg.displayName;
        }
      }

      if (!receiverUid && receiverName) {
        // Fallback lookup by exact displayName in Firestore `users`
        const nameSnap = await getDocs(
          query(collection(db, "users"), where("displayName", "==", receiverName))
        );
        const docSnap = nameSnap.docs[0];
        if (docSnap) {
          const data = docSnap.data() as { email?: string; displayName?: string };
          receiverUid = docSnap.id;
          receiverEmail = normalizeEmail(data.email || receiverEmail);
          receiverName = data.displayName || receiverName;
        }
      }

      if (
        !receiverUid ||
        receiverUid === input.senderUid ||
        notifiedUids.has(receiverUid)
      ) {
        continue;
      }
      notifiedUids.add(receiverUid);

      const payload: Omit<TaskMentionNotificationItem, "id"> = {
        taskKey: input.taskKey,
        taskTitle: input.taskTitle || "Untitled task",
        projectId: input.projectId || "personal_todos",
        commentId: input.commentId,
        commentText: input.commentText,
        senderUid: input.senderUid,
        senderName: input.senderName || "Teammate",
        senderEmail: normalizeEmail(input.senderEmail),
        receiverUid,
        receiverEmail,
        receiverName: receiverName || receiverEmail || "Teammate",
        read: false,
        createdAt: now,
      };

      await addDoc(collection(db, "TaskMention"), payload);
      createdCount += 1;
    } catch (error) {
      console.warn("Failed to dispatch @mention notification:", error);
    }
  }

  return createdCount;
}

/**
 * Real-time Firestore listener for unread `@mention` alerts addressed to the signed-in user.
 */
export function subscribeToUserMentions(
  db: Firestore,
  receiverUid: string,
  onUpdate: (items: TaskMentionNotificationItem[]) => void
): () => void {
  if (!receiverUid) {
    onUpdate([]);
    return () => {};
  }

  const q = query(
    collection(db, "TaskMention"),
    where("receiverUid", "==", receiverUid)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const items: TaskMentionNotificationItem[] = snapshot.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<TaskMentionNotificationItem, "id">),
        }))
        .filter((item) => !item.read);
      items.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
      onUpdate(items);
    },
    (error) => {
      console.warn("Failed to listen to TaskMention:", error);
    }
  );
}

export async function markMentionRead(
  db: Firestore,
  mentionId: string
): Promise<void> {
  if (!mentionId) return;
  try {
    await updateDoc(doc(db, "TaskMention", mentionId), { read: true });
  } catch (error) {
    console.warn("Failed to mark mention read:", mentionId, error);
  }
}

export async function markAllMentionsRead(
  db: Firestore,
  mentionIds: string[]
): Promise<void> {
  if (mentionIds.length === 0) return;
  await Promise.all(mentionIds.map((id) => markMentionRead(db, id)));
}
