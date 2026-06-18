// attendance.js — 勤怠データの公開 API（バックエンド差異を吸収）
import { getBackend } from './store.js';

// 設定
export const getSettings = () => getBackend().getSettings();
export const saveSettings = (patch) => getBackend().saveSettings(patch);

// 日次レコード
export const fetchRecords = (userId, periodKey) => getBackend().fetchRecords(userId, periodKey);
export const upsertRecord = (record) => getBackend().upsertRecord(record);
export const punch = (userId, dateKey, type) => getBackend().punch(userId, dateKey, type);

// 月度ステータス（提出・承認・差戻し）
export const fetchPeriodStatus = (userId, periodKey) => getBackend().fetchPeriodStatus(userId, periodKey);
export const setPeriodStatus = (userId, periodKey, status) => getBackend().setPeriodStatus(userId, periodKey, status);

// 総務（管理者）
export const fetchEmployees = () => getBackend().fetchEmployees();
export const fetchAllRecords = (periodKey) => getBackend().fetchAllRecords(periodKey);
export const fetchAuditLogs = (filter) => getBackend().fetchAuditLogs(filter);
