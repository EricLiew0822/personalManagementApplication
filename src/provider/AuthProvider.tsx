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
    checkLogin();
  }, []);

  function checkLogin() {
    onAuthStateChanged(auth, function (u) {
      if (u) {
        setUser(true);
        setEmail(u.email ?? "");
        setDisplayName(u.displayName ?? "");
        // getUserData();
      } else {
        setUser(false);
        setEmail("");
        setDisplayName("");
        // setUserData(null);
      }
    });
  }

  /**
   * Update displayName on the Firebase user AND sync local context.
   * Call this right after createUserWithEmailAndPassword in the Register flow.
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
