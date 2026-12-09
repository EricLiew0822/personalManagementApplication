// The Money module's single connection point to the host app.
// When merging into another project, only check the paths and names below:
//   app  = result of initializeApp(...)
//   auth = getAuth(app)
//   db   = getFirestore(app)
// If your firebase.ts doesn't export app, use:
//   import { getApp } from "firebase/app";  export const app = getApp();
import { useEffect, useState } from "react";
import { onAuthStateChanged, User } from "firebase/auth";
import { CustomProvider, initializeAppCheck } from "firebase/app-check";
import { app, auth, db } from "../../../config/firebase";
import { APP_CHECK_DEBUG_TOKEN } from "./moneyApiKeys";

export { app, auth, db };

// App Check (needed by the AI features) in debug-token mode; works in Expo Go and on web.
// If the host's firebase.ts already started App Check this throws, which is ignored.
// The token only works for its own Firebase project; change or clear it when switching projects.
const g = globalThis as any;
if (APP_CHECK_DEBUG_TOKEN && !g.__moneyAppCheckStarted) {
  g.__moneyAppCheckStarted = true;
  g.FIREBASE_APPCHECK_DEBUG_TOKEN = g.FIREBASE_APPCHECK_DEBUG_TOKEN ?? APP_CHECK_DEBUG_TOKEN;
  try {
    initializeAppCheck(app, {
      provider: new CustomProvider({
        getToken: () => Promise.reject(new Error("App Check runs in debug-token mode only.")),
      }),
      isTokenAutoRefreshEnabled: true,
    });
  } catch {
    // Already started by the host
  }
}

// Current signed-in user (independent of the host's AuthProvider)
export function useMoneyUser(): User | null {
  const [user, setUser] = useState<User | null>(auth.currentUser);
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  return user;
}
