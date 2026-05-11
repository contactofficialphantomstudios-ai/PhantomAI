import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';

export type User = {
  id: string;
  email: string;
  name?: string | null;
  role: 'owner' | 'admin' | 'user';
  has_pro: boolean;
  pro_expires_at?: string | null;
  daily_messages_used: number;
};

export const API_URL = process.env.EXPO_PUBLIC_BACKEND_URL!;

type AuthState = {
  token: string | null;
  user: User | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, name?: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshUser: () => Promise<void>;
};

const Ctx = createContext<AuthState>({} as any);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const loadFromStorage = useCallback(async () => {
    try {
      const t = await AsyncStorage.getItem('phantom_token');
      if (t) {
        setToken(t);
        const res = await fetch(`${API_URL}/api/auth/me`, {
          headers: { Authorization: `Bearer ${t}` },
        });
        if (res.ok) {
          const u = await res.json();
          setUser(u);
        } else {
          await AsyncStorage.removeItem('phantom_token');
          setToken(null);
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadFromStorage();
  }, [loadFromStorage]);

  const signIn = async (email: string, password: string) => {
    const res = await fetch(`${API_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    if (!res.ok) {
      const e = await res.json().catch(() => ({}));
      throw new Error(e.detail || 'Login failed');
    }
    const data = await res.json();
    await AsyncStorage.setItem('phantom_token', data.access_token);
    setToken(data.access_token);
    setUser(data.user);
    router.replace('/(tabs)/chat');
  };

  const signUp = async (email: string, password: string, name?: string) => {
    const res = await fetch(`${API_URL}/api/auth/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, name }),
    });
    if (!res.ok) {
      const e = await res.json().catch(() => ({}));
      throw new Error(e.detail || 'Signup failed');
    }
    const data = await res.json();
    await AsyncStorage.setItem('phantom_token', data.access_token);
    setToken(data.access_token);
    setUser(data.user);
    router.replace('/(tabs)/chat');
  };

  const signOut = async () => {
    await AsyncStorage.removeItem('phantom_token');
    setToken(null);
    setUser(null);
    router.replace('/auth');
  };

  const refreshUser = async () => {
    if (!token) return;
    const res = await fetch(`${API_URL}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) {
      const u = await res.json();
      setUser(u);
    }
  };

  return (
    <Ctx.Provider value={{ token, user, loading, signIn, signUp, signOut, refreshUser }}>
      {children}
    </Ctx.Provider>
  );
};

export const useAuth = () => useContext(Ctx);

export const apiFetch = async (token: string | null, path: string, init: RequestInit = {}) => {
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (!(init.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${API_URL}${path}`, { ...init, headers });
  return res;
};
