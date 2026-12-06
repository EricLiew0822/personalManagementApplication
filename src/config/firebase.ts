import { getApp, getApps, initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

// Shared Firebase configuration for all modules (TaskManagement, HealthFitness, MoneyManagement)
export const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY ?? "",
  authDomain: "myminiprojectlsy.firebaseapp.com",
  databaseURL: "",
  projectId: "myminiprojectlsy",
  storageBucket: "myminiprojectlsy.firebasestorage.app",
  messagingSenderId: "805464461031",
  appId: "1:805464461031:web:ed6d2d9f0d26758c8c5c42",
};

export const app =
  getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
export const auth = getAuth(app);
export const db = getFirestore(app);
