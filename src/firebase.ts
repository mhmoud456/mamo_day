import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/tasks',
];

const app = initializeApp(firebaseConfig);
const firestoreDatabaseId = firebaseConfig.firestoreDatabaseId;

let dbInstance: Firestore;
try {
  dbInstance = initializeFirestore(
    app,
    {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    },
    firestoreDatabaseId
  );
} catch {
  dbInstance = getFirestore(app, firestoreDatabaseId);
}

export const db = dbInstance;
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

for (const scope of WORKSPACE_SCOPES) {
  googleProvider.addScope(scope);
}

googleProvider.setCustomParameters({
  prompt: 'select_account',
});

// In-memory cache only (never persisted to localStorage/sessionStorage)
let cachedWorkspaceToken: string | null = null;
let cachedWorkspaceTokenExpiresAt: number | null = null;
const tokenListeners = new Set<(token: string | null) => void>();

function notifyWorkspaceToken(token: string | null) {
  cachedWorkspaceToken = token;
  cachedWorkspaceTokenExpiresAt = token ? Date.now() + 55 * 60 * 1000 : null;
  for (const listener of tokenListeners) {
    listener(token);
  }
}

onAuthStateChanged(auth, (user) => {
  if (!user) {
    notifyWorkspaceToken(null);
  }
});

export function getWorkspaceAccessToken(): string | null {
  if (cachedWorkspaceToken && cachedWorkspaceTokenExpiresAt && Date.now() > cachedWorkspaceTokenExpiresAt) {
    notifyWorkspaceToken(null);
    return null;
  }
  return cachedWorkspaceToken;
}

export function getWorkspaceTokenRemainingMinutes(): number | null {
  if (!cachedWorkspaceToken || !cachedWorkspaceTokenExpiresAt) return null;
  return Math.max(0, Math.round((cachedWorkspaceTokenExpiresAt - Date.now()) / 60000));
}

export function isWorkspaceTokenExpiringSoon(): boolean {
  const rem = getWorkspaceTokenRemainingMinutes();
  return rem !== null && rem <= 10;
}

export function clearWorkspaceAccessToken(): void {
  notifyWorkspaceToken(null);
}

export function subscribeWorkspaceToken(
  listener: (token: string | null) => void
): () => void {
  tokenListeners.add(listener);
  listener(cachedWorkspaceToken);
  return () => {
    tokenListeners.delete(listener);
  };
}

export async function signInWithGoogleWorkspace(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  const result = await signInWithPopup(auth, googleProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const accessToken = credential?.accessToken ?? null;
  if (accessToken) {
    notifyWorkspaceToken(accessToken);
  }
  return { user: result.user, accessToken };
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: client is offline.');
    }
  }
}

testConnection();
