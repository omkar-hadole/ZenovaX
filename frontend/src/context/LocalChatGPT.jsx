import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { Link2, Unlink } from 'lucide-react';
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

function ConnectionDialog({ disconnect, onCancel, onConfirm }) {
    const dialog = useRef(null);
    const Icon = disconnect ? Unlink : Link2;

    useEffect(() => {
        const element = dialog.current;
        element.showModal();
        return () => element.close();
    }, []);

    return (
        <dialog
            ref={dialog}
            aria-labelledby="chatgpt-title"
            aria-describedby="chatgpt-description"
            onCancel={onCancel}
            onKeyDown={event => event.stopPropagation()}
            onClick={event => { if (event.target === event.currentTarget) onCancel(); }}
            className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/45 backdrop:backdrop-blur-sm dark:bg-gray-900 dark:text-white"
        >
            <div className="p-6">
                <div className={`mb-4 flex size-11 items-center justify-center rounded-xl ${disconnect
                    ? 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300'
                    : 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300'}`}>
                    <Icon aria-hidden="true" size={22} />
                </div>
                <h2 id="chatgpt-title" className="text-xl font-semibold">
                    {disconnect ? 'Disconnect ChatGPT?' : 'Connect ChatGPT?'}
                </h2>
                <p id="chatgpt-description" className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-gray-300">
                    {disconnect
                        ? 'Every device signed in to this ZenovaX account will lose access to your ChatGPT plan. You can reconnect from your Mac anytime.'
                        : 'This Mac will link ChatGPT to your ZenovaX account. Every device signed in to this account can use your ChatGPT plan until you disconnect.'}
                </p>
                <div className="mt-6 flex justify-end gap-3 text-sm font-medium">
                    <button type="button" onClick={onCancel}
                        className="min-h-11 cursor-pointer rounded-xl border border-slate-200 px-4 hover:bg-slate-50 dark:border-gray-700 dark:hover:bg-gray-800">
                        Cancel
                    </button>
                    <button type="button" onClick={onConfirm}
                        className={`min-h-11 cursor-pointer rounded-xl px-4 text-white ${disconnect
                            ? 'bg-rose-600 hover:bg-rose-700' : 'bg-indigo-600 hover:bg-indigo-700'}`}>
                        {disconnect ? 'Disconnect' : 'Connect'}
                    </button>
                </div>
            </div>
        </dialog>
    );
}

function LocalConnection({ children, userId }) {
    const [action, setAction] = useState(null);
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
            sessionStorage.setItem(pendingUser, userId);
            const result = await startLogin();
            if (result.status === 'needs-extension') setExtension(result.installUrl);
        } catch {
            setError('Could not start ChatGPT sign-in. Please try again.');
        }
    }

    async function logout() {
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
        login: desktop ? () => setAction('connect') : login,
        logout: () => setAction('disconnect'),
    };
    return (
        <Connection.Provider value={value}>
            {children}
            {action && (
                <ConnectionDialog
                    disconnect={action === 'disconnect'}
                    onCancel={() => setAction(null)}
                    onConfirm={() => {
                        setAction(null);
                        if (action === 'disconnect') logout();
                        else login();
                    }}
                />
            )}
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
