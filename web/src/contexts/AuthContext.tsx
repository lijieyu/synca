import { closeImagePreview } from '../utils/imagePreview';
import React, { createContext, useContext, useState, useEffect } from 'react';
import { api, type AccessStatus } from '../api/client';

import { logoutQueue } from '../api/logoutQueue';

const logouts = logoutQueue(localStorage);

interface AuthContextType {
  token: string | null;
  isAuthenticated: boolean;
  isAdmin: boolean;
  userId: string | null;
  email: string | null;
  plan: string | null;
  accessStatus: AccessStatus | null;
  login: (token: string, isAdmin?: boolean, email?: string, plan?: string) => void;
  logout: () => void;
  refreshAccessStatus: () => Promise<boolean | void>;
}

const AuthContext = createContext<AuthContextType>({
  token: null,
  isAuthenticated: false,
  isAdmin: false,
  userId: null,
  email: null,
  plan: null,
  accessStatus: null,
  login: () => {},
  logout: () => {},
  refreshAccessStatus: async () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [token, setToken] = useState<string | null>(localStorage.getItem('authToken'));
  const [isAdmin, setIsAdmin] = useState<boolean>(localStorage.getItem('isAdmin') === 'true');
  const [userId, setUserId] = useState<string | null>(localStorage.getItem('userId'));
  const [email, setEmail] = useState<string | null>(localStorage.getItem('userEmail'));
  const [plan, setPlan] = useState<string | null>(localStorage.getItem('userPlan'));
  const [accessStatus, setAccessStatus] = useState<AccessStatus | null>(null);

  const refreshAccessStatus = async () => {
    if (!token) return;
    try {
      const res = await api.getMyProfile();
      if (token !== localStorage.getItem('authToken')) return false;
      setUserId(res.userId);localStorage.setItem('userId',res.userId);
      if (res.isAdmin !== undefined) {
        setIsAdmin(res.isAdmin);
        localStorage.setItem('isAdmin', res.isAdmin ? 'true' : 'false');
      }
      if (res.email) {
        setEmail(res.email);
        localStorage.setItem('userEmail', res.email);
      }
      if (res.accessStatus) {
        setPlan(res.accessStatus.plan);
        setAccessStatus(res.accessStatus);
        localStorage.setItem('userPlan', res.accessStatus.plan);
      }
      return true;
    } catch (err) {
      console.error('[auth] profile fetch failed:', err);
      return false;
    }
  };

  useEffect(() => {
    if (token) {
      refreshAccessStatus();
    }
  }, [token]);

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== 'authToken' && event.key !== null) return;
      closeImagePreview();
      api.resetSession();
      setToken(localStorage.getItem('authToken'));
      setIsAdmin(false);
      setUserId(null);
      setEmail(null);
      setPlan(null);
      setAccessStatus(null);
    };
    const retry = () => { void logouts.flush(); };
    const retryPending = () => { void logouts.flush(false); };
    retry();
    window.addEventListener('online', retry);
    window.addEventListener('focus', retryPending);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener('online', retry);
      window.removeEventListener('focus', retryPending);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const login = (newToken: string, adminStatus?: boolean, userEmail?: string, userPlan?: string) => {
    const previous = localStorage.getItem('authToken');
    if (previous && previous !== newToken) void logouts.revoke(previous);
    localStorage.setItem('authToken', newToken);
    closeImagePreview();
    api.resetSession();
    setAccessStatus(null);
    localStorage.removeItem('isAdmin');
    localStorage.removeItem('userId');setUserId(null);
    localStorage.removeItem('userEmail');
    localStorage.removeItem('userPlan');
    setIsAdmin(false);
    setEmail(null);
    setPlan(null);
    if (adminStatus !== undefined) {
      localStorage.setItem('isAdmin', adminStatus ? 'true' : 'false');
      setIsAdmin(adminStatus);
    }
    if (userEmail) {
      localStorage.setItem('userEmail', userEmail);
      setEmail(userEmail);
    }
    if (userPlan) {
      localStorage.setItem('userPlan', userPlan);
      setPlan(userPlan);
    }
    setToken(newToken);
  };

  const logout = () => {
    if (token !== localStorage.getItem('authToken')) return;
    if (token) void logouts.revoke(token);
    localStorage.removeItem('authToken');
    closeImagePreview();
    api.resetSession();
    localStorage.removeItem('isAdmin');
    localStorage.removeItem('userId');setUserId(null);
    localStorage.removeItem('userEmail');
    localStorage.removeItem('userPlan');
    setToken(null);
    setIsAdmin(false);
    setEmail(null);
    setPlan(null);
    setAccessStatus(null);
  };

  return (
    <AuthContext.Provider value={{ 
      token, 
      isAuthenticated: !!token, 
      isAdmin, 
      email, userId,
      plan, 
      accessStatus,
      login, 
      logout,
      refreshAccessStatus
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
