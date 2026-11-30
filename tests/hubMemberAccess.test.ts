import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import axios from 'axios';
import { apiClient } from '@/services/api/client';
import { CLAUDE_MANUAL_CODE_PATTERN, fetchHubAccess, isHttpsUrl } from '@/services/api/hub';
import { parseWhoami, useAccessStore } from '@/stores/useAccessStore';
import { useAuthStore } from '@/stores/useAuthStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { useNotificationStore } from '@/stores/useNotificationStore';
import { buildMemberRoutingPatch, readMemberRoutingForm } from '@/features/config/memberRouting';

const spies: Array<{ mockRestore(): void }> = [];
const originalFetchConfig = useConfigStore.getState().fetchConfig;
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const memory = new Map<string, string>();
beforeAll(() => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, value),
      removeItem: (key: string) => memory.delete(key),
    },
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: { host: 'proxy.invalid' }, dispatchEvent: () => true },
  });
});
afterAll(() => {
  if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
  else Reflect.deleteProperty(globalThis, 'localStorage');
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
  else Reflect.deleteProperty(globalThis, 'window');
});
afterEach(() => {
  spies.splice(0).forEach((spy) => spy.mockRestore());
  useConfigStore.setState({ fetchConfig: originalFetchConfig });
  apiClient.setConfig({ apiBase: '', managementKey: '' });
  useAuthStore.setState({ isAuthenticated: false, connectionStatus: 'disconnected' });
  useAccessStore.getState().reset();
  useNotificationStore.setState({ notifications: [] });
});

const credentials = {
  apiBase: 'https://gateway.invalid/hub',
  managementKey: 'fixture-only',
  rememberPassword: false,
};

describe('whoami', () => {
  test('only role member makes a member session', () => {
    expect(parseWhoami({ role: 'member', label: 'jp' })).toEqual({ role: 'member', label: 'jp' });
    expect(parseWhoami({ role: 'admin', label: 'x' })).toEqual({ role: 'admin' });
    expect(parseWhoami('<html>')).toEqual({ role: 'admin' });
    expect(parseWhoami(null)).toEqual({ role: 'admin' });
  });

  test('asks <base>/v0/management/whoami and treats any failure as admin', async () => {
    const get = spyOn(axios, 'get').mockResolvedValueOnce({
      data: { role: 'member', label: 'jp' },
    });
    spies.push(get);
    expect(await fetchHubAccess('https://gateway.invalid/hub', 'k')).toEqual({
      role: 'member',
      label: 'jp',
    });
    expect(get).toHaveBeenCalledWith(
      'https://gateway.invalid/hub/v0/management/whoami',
      expect.objectContaining({ headers: { Authorization: 'Bearer k' } })
    );
    get.mockRejectedValueOnce(Object.assign(new Error('404'), { response: { status: 404 } }));
    expect(await fetchHubAccess('https://gateway.invalid/hub', 'k')).toEqual({ role: 'admin' });
  });
});

describe('login access level', () => {
  test('the real hub (no whoami) logs in as admin', async () => {
    spies.push(spyOn(useConfigStore.getState(), 'fetchConfig').mockResolvedValue({} as never));
    spies.push(spyOn(axios, 'get').mockRejectedValue(new Error('404')));
    await useAuthStore.getState().login(credentials);
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAccessStore.getState().access).toEqual({ role: 'admin' });
  });

  test('a member logs in even when the gateway refuses the config', async () => {
    const forbidden = Object.assign(new Error('members cannot read config'), { status: 403 });
    spies.push(spyOn(useConfigStore.getState(), 'fetchConfig').mockRejectedValue(forbidden));
    spies.push(spyOn(axios, 'get').mockResolvedValue({ data: { role: 'member', label: 'jp' } }));
    await useAuthStore.getState().login(credentials);
    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAccessStore.getState().access).toEqual({ role: 'member', label: 'jp' });
  });

  test('a 403 config without a member whoami still fails the login', async () => {
    const forbidden = Object.assign(new Error('forbidden'), { status: 403 });
    spies.push(spyOn(useConfigStore.getState(), 'fetchConfig').mockRejectedValue(forbidden));
    spies.push(spyOn(axios, 'get').mockRejectedValue(new Error('404')));
    await expect(useAuthStore.getState().login(credentials)).rejects.toBe(forbidden);
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });
});

describe('member notices', () => {
  test('a gateway 403 shows once, as a warning', () => {
    useAccessStore.getState().setAccess({ role: 'member', label: 'jp' });
    useAccessStore.getState().noteForbidden('only accounts you added can be deleted');
    const { showNotification } = useNotificationStore.getState();
    showNotification('Delete failed: only accounts you added can be deleted', 'error');
    showNotification('Delete failed: only accounts you added can be deleted', 'error');
    const { notifications } = useNotificationStore.getState();
    expect(notifications).toHaveLength(1);
    expect(notifications[0].type).toBe('warning');
  });

  test('admin sessions keep every error toast as is', () => {
    useAccessStore.getState().noteForbidden('anything');
    const { showNotification } = useNotificationStore.getState();
    showNotification('anything', 'error');
    showNotification('anything', 'error');
    const { notifications } = useNotificationStore.getState();
    expect(notifications).toHaveLength(2);
    expect(notifications.every((item) => item.type === 'error')).toBe(true);
  });
});

describe('member routing settings', () => {
  const raw = {
    routing: {
      strategy: 'round-robin',
      'session-affinity': true,
      'session-affinity-ttl': '1h',
      retry: { 'request-retry': 3, 'max-retry-interval': 30 },
    },
    access: { 'api-keys': ['never-read'] },
  };

  test('patches only the routing keys that changed', () => {
    const base = readMemberRoutingForm(raw);
    expect(buildMemberRoutingPatch(base, base)).toBeNull();
    expect(
      buildMemberRoutingPatch(base, {
        ...base,
        strategy: 'fill-first',
        requestRetry: '5',
        disableCooling: true,
      })
    ).toEqual({
      routing: {
        strategy: 'fill-first',
        retry: { 'request-retry': 5 },
        cooldown: { 'disable-cooling': true },
      },
    });
  });

  test('skips numbers that are not whole', () => {
    const base = readMemberRoutingForm(raw);
    expect(buildMemberRoutingPatch(base, { ...base, requestRetry: '2.5' })).toBeNull();
  });
});

test('a Claude manual code is <code>#<state>', () => {
  expect(CLAUDE_MANUAL_CODE_PATTERN.test('abc123#xyz789')).toBe(true);
  expect(CLAUDE_MANUAL_CODE_PATTERN.test('a-b.c_d#E-f_g.h')).toBe(true);
  expect(CLAUDE_MANUAL_CODE_PATTERN.test('abc123')).toBe(false);
  expect(CLAUDE_MANUAL_CODE_PATTERN.test('http://localhost:54545/callback?code=a#b')).toBe(false);
});

test('only https login links are followed', () => {
  expect(isHttpsUrl('https://claude.ai/oauth/authorize?x=1')).toBe(true);
  expect(isHttpsUrl('https://auth.openai.com/codex/device')).toBe(true);
  for (const bad of [
    'javascript:alert(1)',
    'data:text/html,x',
    'http://claude.ai',
    'about:blank',
    '',
    'not a url',
    42,
  ]) {
    expect(isHttpsUrl(bad)).toBe(false);
  }
});
