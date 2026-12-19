/**
 * Phone unlock (Face ID / fingerprint) using WebAuthn's platform authenticator.
 * This is an APP LOCK on top of the saved sign-in: after enabling it, opening the app asks the phone to verify you.
 * It does not replace the password and the assertion is not verified by a server, so it protects against someone
 * picking up an unlocked phone, not against someone with access to the browser's storage.
 */
const KEY = 'nidhi.biometric';
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export const biometric = {
  async supported(): Promise<boolean> {
    try {
      return (
        !!window.PublicKeyCredential &&
        (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
      );
    } catch {
      return false;
    }
  },
  enabledFor(userId: string): boolean {
    try {
      return JSON.parse(localStorage.getItem(KEY) || 'null')?.user === userId;
    } catch {
      return false;
    }
  },
  async enable(userId: string, name: string): Promise<void> {
    const cred = (await navigator.credentials.create({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        rp: { name: 'Nidhi' },
        user: { id: new TextEncoder().encode(userId), name, displayName: name },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'discouraged',
        },
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;
    if (!cred) throw new Error('Biometric setup was cancelled');
    localStorage.setItem(KEY, JSON.stringify({ user: userId, id: b64(cred.rawId) }));
  },
  async verify(): Promise<boolean> {
    try {
      const stored = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!stored) return true;
      const got = await navigator.credentials.get({
        publicKey: {
          challenge: crypto.getRandomValues(new Uint8Array(32)),
          userVerification: 'required',
          timeout: 60000,
          allowCredentials: [{ type: 'public-key', id: unb64(stored.id), transports: ['internal'] }],
        },
      });
      return !!got;
    } catch {
      return false;
    }
  },
  disable() {
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* ignore */
    }
  },
};
