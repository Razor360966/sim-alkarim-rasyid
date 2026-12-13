import { doc, getDoc, setDoc, serverTimestamp } from "firebase/firestore";
import { db } from "../firebase/config";
import { APP_CONFIG, AppConfig } from "../config/appConfig";

const COLLECTION_NAME = "school_settings";
const DOCUMENT_ID = "identity";

export const schoolIdentityService = {
  async getIdentity(): Promise<AppConfig> {
    try {
      const docRef = doc(db, COLLECTION_NAME, DOCUMENT_ID);
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        const data = docSnap.data();
        return {
          ...APP_CONFIG,
          ...data
        };
      }
    } catch (error) {
      console.warn("Using baseline APP_CONFIG due to Firestore fetch state:", error);
    }
    return APP_CONFIG;
  },

  async updateIdentity(identityData: Partial<AppConfig>, userName?: string): Promise<AppConfig> {
    const docRef = doc(db, COLLECTION_NAME, DOCUMENT_ID);
    const snap = await getDoc(docRef);
    const existingData = snap.exists() ? (snap.data() as Partial<AppConfig>) : {};
    const payloadToWrite = snap.exists()
      ? {
          ...identityData,
          updatedAt: serverTimestamp(),
          updatedBy: userName || "Admin"
        }
      : {
          ...APP_CONFIG,
          ...identityData,
          updatedAt: serverTimestamp(),
          updatedBy: userName || "Admin"
        };
    await setDoc(docRef, payloadToWrite, { merge: true });
    return {
      ...APP_CONFIG,
      ...existingData,
      ...identityData
    } as AppConfig;
  }
};
