/**
 * Hub endpoints (my-changes) the dashboard's v8 client does not have, under
 * `<base>/v0/management`: `whoami` (member gateway only), a manual (paste the code) Claude login
 * and a device-code Codex login (Aryan's hub patch, also served through the member gateway).
 */

import axios from 'axios';
import { parseWhoami, type HubAccess } from '@/stores/useAccessStore';
import { apiClient } from './client';

const WHOAMI_TIMEOUT_MS = 5000;

export interface HubManualLogin {
  status: 'ok';
  url: string;
  state: string;
  flow: 'manual';
  expires_in?: number;
}

export interface HubDeviceLogin {
  status: 'ok';
  url: string;
  state: string;
  flow: 'device';
  user_code: string;
  expires_in?: number;
}

export interface HubAuthStatus {
  status: 'ok' | 'wait' | 'error';
  error?: string;
  /** Auth file name of the account that was saved (on ok). */
  auth_id?: string;
  email?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const readString = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

export const isManualLogin = (value: unknown): value is HubManualLogin =>
  isRecord(value) &&
  value.flow === 'manual' &&
  Boolean(readString(value.url)) &&
  Boolean(readString(value.state));

export const isDeviceLogin = (value: unknown): value is HubDeviceLogin =>
  isRecord(value) &&
  value.flow === 'device' &&
  Boolean(readString(value.url)) &&
  Boolean(readString(value.state)) &&
  Boolean(readString(value.user_code));

/**
 * Login links from the hub are only ever followed, copied or linked when they are https. The
 * admin page has no CSP, so a `javascript:` or `data:` link must never reach a tab or an href.
 */
export const isHttpsUrl = (value: unknown): value is string => {
  if (typeof value !== 'string') return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
};

/** A Claude manual-login code is `<code>#<state>`, as shown on Anthropic's page. */
export const CLAUDE_MANUAL_CODE_PATTERN = /^[\w.-]+#[\w.-]+$/;

/**
 * `GET <base>/v0/management/whoami`. Only a 200 with role member makes a member session; a 404
 * (the real hub has no whoami), any error or any other body means admin.
 */
export async function fetchHubAccess(apiBase: string, managementKey: string): Promise<HubAccess> {
  try {
    const response = await axios.get<unknown>(`${apiBase}/v0/management/whoami`, {
      headers: { Authorization: `Bearer ${managementKey}` },
      timeout: WHOAMI_TIMEOUT_MS,
      maxRedirects: 0,
      validateStatus: (status) => status === 200,
    });
    return parseWhoami(response.data);
  } catch {
    return { role: 'admin' };
  }
}

export const hubApi = {
  startClaudeManual: () =>
    apiClient.get<unknown>(apiClient.hubV0Url('/anthropic-auth-url'), {
      params: { manual: 1 },
    }),

  startCodexDevice: () => apiClient.get<unknown>(apiClient.hubV0Url('/codex-device-auth-url')),

  /** Claude manual login: the pasted `<code>#<state>` goes in as the code. */
  submitClaudeCode: (code: string, state: string) =>
    apiClient.post<{ status: string }>(apiClient.hubV0Url('/oauth-callback'), {
      provider: 'anthropic',
      code,
      state,
    }),

  getAuthStatus: (state: string) =>
    apiClient.get<HubAuthStatus>(apiClient.hubV0Url('/get-auth-status'), { params: { state } }),

  cancel: (state: string) =>
    apiClient.delete(apiClient.hubV0Url('/oauth-session'), { params: { state } }),
};
