// Uses the host Personal Management Application's shared Firebase & Gemini config.
export const useFirebase = true;

/**
 * Shows the "Demo data" tools on the Goals tab during development or when EXPO_PUBLIC_DEMO=true.
 */
export const demoTools = __DEV__ || process.env.EXPO_PUBLIC_DEMO === "true";
