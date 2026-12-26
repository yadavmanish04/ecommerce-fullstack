/* eslint-disable react-refresh/only-export-components -- Provider aur useAuth hook ek hi file mein rakhe hain */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api, setUnauthorizedHandler, tokenStore } from '../lib/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState(null);
  // 'loading' = token hai, abhi server se pooch rahe hain ki abhi bhi valid hai ya nahi
  const [status, setStatus] = useState(() => (tokenStore.get() ? 'loading' : 'anonymous'));

  const logout = useCallback(() => {
    tokenStore.clear();
    setUser(null);
    setStatus('anonymous');
    queryClient.clear(); // pichle user ka private data cache mein na rahe
  }, [queryClient]);

  // Kisi bhi request par 401 aaye to apne aap logout
  useEffect(() => {
    setUnauthorizedHandler(logout);
    return () => setUnauthorizedHandler(null);
  }, [logout]);

  // Page refresh par session wapas: token se /auth/me
  useEffect(() => {
    if (!tokenStore.get()) return undefined;

    const controller = new AbortController();
    api
      .me({ signal: controller.signal })
      .then((res) => {
        setUser(res.user);
        setStatus('authenticated');
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return;
        if (err instanceof ApiError && err.status === 401) tokenStore.clear();
        setStatus('anonymous');
      });

    return () => controller.abort();
  }, []);

  const establish = useCallback((result) => {
    tokenStore.set(result.token);
    setUser(result.user);
    setStatus('authenticated');
    return result.user;
  }, []);

  const login = useCallback(async (credentials) => establish(await api.login(credentials)), [establish]);
  const signup = useCallback(async (details) => establish(await api.signup(details)), [establish]);
  const googleLogin = useCallback(async (body) => establish(await api.googleLogin(body)), [establish]);

  const value = useMemo(
  () => ({ user, status, login, signup, googleLogin, logout }),
  [user, status, login, signup, googleLogin, logout]
);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}