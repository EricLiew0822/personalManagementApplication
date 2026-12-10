import React, { createContext, useState, useEffect } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../config/firebase";

type ContextProps = {
  user: null | boolean;
  email: string;
  displayName: string;
  refreshDisplayName: (name: string) => Promise<void>;
};

const AuthContext = createContext<ContextProps>({
  user: null,
  email: "",
  displayName: "",
  refreshDisplayName: async () => {},
});

interface Props {
  children: React.ReactNode;
}

const AuthProvider = (props: Props) => {
  // user null = loading
  const [user, setUser] = useState<null | boolean>(null);
  const [email, setEmail] = useState<string>("");
  const [displayName, setDisplayName] = useState<string>("");

  useEffect(() => {
    // Returns the unsubscribe function so the listener is removed on unmount
    return onAuthStateChanged(auth, (u) => {
      if (u) {
        setUser(true);
        setEmail(u.email ?? "");
        setDisplayName(u.displayName ?? "");
      } else {
        setUser(false);
        setEmail("");
        setDisplayName("");
      }
    });
  }, []);

  /**
   * Sync the local displayName after the caller has already called
   * updateProfile() on the Firebase user (Register / Profile flows).
   */
  const refreshDisplayName = async (name: string) => {
    setDisplayName(name);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        email,
        displayName,
        refreshDisplayName,
      }}
    >
      {props.children}
    </AuthContext.Provider>
  );
};

export { AuthContext, AuthProvider };
