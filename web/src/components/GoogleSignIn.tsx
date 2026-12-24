import { useEffect, useRef, useState } from 'react';
import { apiGet, apiPost } from '../lib/api';
import type { SessionUser } from '../lib/auth';

interface CredentialResponse {
  credential?: string;
}

interface GoogleIdentity {
  accounts: {
    id: {
      initialize: (options: { client_id: string; callback: (response: CredentialResponse) => void }) => void;
      renderButton: (parent: HTMLElement, options: Record<string, string | number>) => void;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleIdentity;
  }
}

const SCRIPT_ID = 'google-identity-script';

function loadGoogleScript(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
    const script = existing ?? document.createElement('script');
    script.addEventListener('load', () => resolve(), { once: true });
    script.addEventListener('error', () => reject(new Error('Could not load Google sign-in.')), { once: true });
    if (!existing) {
      script.id = SCRIPT_ID;
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
  });
}

/**
 * "Continue with Google" button. It signs in to the account that owns the Google email.
 * A new email creates a player account on the server. Hidden while GOOGLE_CLIENT_ID is empty.
 */
export function GoogleSignIn({
  onDone,
  onError,
}: {
  onDone: (result: { token: string; user: SessionUser }) => void;
  onError: (message: string) => void;
}) {
  const buttonRef = useRef<HTMLDivElement | null>(null);
  const [clientId, setClientId] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    apiGet<{ googleEnabled?: boolean; googleClientId?: string }>('/config')
      .then((data) => {
        if (alive && data.googleEnabled && data.googleClientId) setClientId(data.googleClientId);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!clientId) return;
    let alive = true;
    loadGoogleScript()
      .then(() => {
        if (!alive || !buttonRef.current || !window.google) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (response) => {
            if (!response.credential) {
              onError('Google did not return a sign-in token. Try again.');
              return;
            }
            apiPost<{ token: string; user: SessionUser }>('/auth/google', { credential: response.credential })
              .then(onDone)
              .catch((caught) => onError(caught instanceof Error ? caught.message : 'Google sign-in failed.'));
          },
        });
        window.google.accounts.id.renderButton(buttonRef.current, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'pill',
          width: 320,
        });
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [clientId, onDone, onError]);

  if (!clientId || failed) return null;

  return (
    <div className="mb-5 space-y-3">
      <div ref={buttonRef} className="flex justify-center" />
      <div className="flex items-center gap-3 text-xs text-slate-500">
        <span className="h-px flex-1 bg-slate-200" />
        or sign in with password or code
        <span className="h-px flex-1 bg-slate-200" />
      </div>
    </div>
  );
}
