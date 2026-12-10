// The Money module's single connection point to the host app.
// When merging into another project, only check the paths and names below:
//   app  = result of initializeApp(...)
//   auth = getAuth(app)
//   db   = getFirestore(app)
// If your firebase.ts doesn't export app, use:
//   import { getApp } from "firebase/app";  export const app = getApp();
import { useEffect, useState } from "react";
import { onAuthStateChanged, User } from "firebase/auth";
import { app, auth, db } from "../../../config/firebase";

export { app, auth, db };

// Current signed-in user (independent of the host's AuthProvider)
export function useMoneyUser(): User | null {
  const [user, setUser] = useState<User | null>(auth.currentUser);
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  return user;
}
