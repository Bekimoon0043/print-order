import * as supabase from './supabase.js';
import * as fileStore from './file-store.js';

const adapter = (env) => env.STORAGE_MODE === 'filesystem' ? fileStore : supabase;

export const insertOrder = (env, ...args) => adapter(env).insertOrder(env, ...args);
export const getOrder = (env, ...args) => adapter(env).getOrder(env, ...args);
export const updateOrder = (env, ...args) => adapter(env).updateOrder(env, ...args);
export const claimPayment = (env, ...args) => adapter(env).claimPayment(env, ...args);
export const claimNotification = (env, ...args) => adapter(env).claimNotification(env, ...args);
export const releaseStaleNotifications = (env, ...args) => adapter(env).releaseStaleNotifications(env, ...args);
export const listOrders = (env, ...args) => adapter(env).listOrders(env, ...args);
export const findOrderByPaymentRef = (env, ...args) => adapter(env).findOrderByPaymentRef(env, ...args);
export const consumeRateLimit = (env, ...args) => adapter(env).consumeRateLimit(env, ...args);
export const pendingStorageBytes = (env, ...args) => adapter(env).pendingStorageBytes(env, ...args);
export const createSignedUpload = (env, ...args) => adapter(env).createSignedUpload(env, ...args);
export const storedFileInfo = (env, ...args) => adapter(env).storedFileInfo(env, ...args);
export const getStoredFile = (env, ...args) => adapter(env).getStoredFile(env, ...args);
export const deleteStoredFile = (env, ...args) => adapter(env).deleteStoredFile(env, ...args);
export const createSignedDownload = (env, ...args) => adapter(env).createSignedDownload(env, ...args);
export const rest = (env, ...args) => adapter(env).rest(env, ...args);
export const uploadStoredFile = (env, ...args) => adapter(env).uploadStoredFile(env, ...args);
export const downloadStoredFile = (env, ...args) => adapter(env).downloadStoredFile(env, ...args);
