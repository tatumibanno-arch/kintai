// auth.js — 認証の公開 API（バックエンド差異を吸収）
import { getBackend } from './store.js';

export const signUp = (args) => getBackend().signUp(args);
export const signIn = (args) => getBackend().signIn(args);
export const signOut = () => getBackend().signOut();
export const getCurrentUser = () => getBackend().getCurrentUser();
export const getProfile = (userId) => getBackend().getProfile(userId);
export const updateProfile = (userId, patch) => getBackend().updateProfile(userId, patch);
export const onAuthChange = (cb) => getBackend().onAuthChange(cb);

export async function isAdmin() {
  const p = await getProfile();
  return p?.role === 'admin';
}
