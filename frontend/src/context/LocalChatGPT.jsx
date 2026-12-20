import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useSignInWithChatGPT, openaiAuthHeaders } from '@openai-oauth/react';
import { completeLogin, startLogin } from '@openai-oauth/web';
import { useAuth } from './AuthContext';
import { apiCall, getCsrfToken, setCsrfToken } from '../utils/api';

const local = import.meta.env.VITE_LOCAL_CHATGPT === 'true';
const desktop = location.origin === 'http://localhost:5173';
const Connection = createContext(null);
const linkPath = '/help/chatgpt-link';
const pendingUser = 'zen-link-user';

export const chatGPTHeaders = local ? async () => ({}) : openaiAuthHeaders;

function useLinkedChatGPT({ onSuccess } = {}) {
    const connection = useContext(Connection);
    const callback = useRef(onSuccess);
    callback.current = onSuccess;
    useEffect(() => {
        if (connection.isSignedIn) callback.current?.();
    }, [connection.isSignedIn]);
    return connection;
}

export const useChatGPT = local ? useLinkedChatGPT : useSignInWithChatGPT;

async function linkRequest(method, body) {
    if (!getCsrfToken()) {
        const { csrfToken } = await apiCall('/auth/csrf');
        setCsrfToken(csrfToken);
    }
    return apiCall(linkPath, { method, body });
}

function LocalConnection({ children, userId }) {
    const [connected, setConnected] = useState(false);
    const [extension, setExtension] = useState(null);
    const [error, setError] = useState('');
    const completion = useRef(null);
    const revision = useRef(0);

    useEffect(() => {
        if (!userId) return;
        let active = true;
        async function check() {
            const request = ++revision.current;
            try {
                const query = new URLSearchParams(location.search);
                if (desktop && query.has('state') && (query.has('code') || query.has('error'))
                    && sessionStorage.getItem(pendingUser) === userId) {
                    // Only one component may redeem the one-time OAuth code.
                    completion.current ??= completeLogin({
                        sessionStore: {
                            get: async () => null,
                            set: session => linkRequest('POST', { userId, session }),
                            clear: async () => {},
                        },
                    });
                    await completion.current;
                    sessionStorage.removeItem(pendingUser);
                }
                const result = await apiCall(linkPath);
                if (active && request === revision.current) {
                    setConnected(result.connected);
                    setError('');
                }
            } catch {
                if (active && request === revision.current) setError('Could not check ChatGPT. Try connecting again on your desktop.');
            }
        }
        check();
        window.addEventListener('focus', check);
        return () => {
            active = false;
            window.removeEventListener('focus', check);
        };
    }, [userId]);

    async function login() {
        try {
            if (!desktop) {
                const result = await apiCall(linkPath);
                setConnected(result.connected);
                setError(result.connected ? '' : 'Connect ChatGPT on your desktop with this ZenovaX account, then try again.');
                return;
            }
            if (!window.confirm('Link ChatGPT to your ZenovaX account on this Mac? Other devices signed into this account can use your ChatGPT plan until you disconnect.')) return;
            sessionStorage.setItem(pendingUser, userId);
            const result = await startLogin();
            if (result.status === 'needs-extension') setExtension(result.installUrl);
        } catch {
            setError('Could not start ChatGPT sign-in. Please try again.');
        }
    }

    async function logout() {
        if (!window.confirm('Disconnect ChatGPT from all devices using this local ZenovaX account?')) return;
        try {
            await linkRequest('DELETE');
            revision.current++;
            setConnected(false);
            setError('');
        } catch {
            setError('Disconnect failed. Please try again.');
        }
    }

    const value = {
        isSignedIn: connected,
        status: extension && !connected ? 'needs-extension' : connected ? 'signed-in' : 'signed-out',
        installUrl: extension,
        login,
        logout,
    };
    return (
        <Connection.Provider value={value}>
            {children}
            {error && <button role="alert" onClick={() => setError('')}
                className="fixed bottom-5 left-1/2 z-[9999] w-80 -translate-x-1/2 rounded-xl bg-slate-900 p-4 text-sm text-white">
                {error} ×
            </button>}
        </Connection.Provider>
    );
}

export function ChatGPTProvider({ children }) {
    const { user } = useAuth();
    if (!local) return children;
    return <LocalConnection key={user?.id} userId={user?.id}>{children}</LocalConnection>;
}
