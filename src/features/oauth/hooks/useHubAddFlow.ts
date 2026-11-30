/**
 * my-changes: the smooth Claude and Codex add flow (admin and member sessions).
 *
 * Claude: `anthropic-auth-url?manual=1` opens Anthropic's login in a tab that was opened
 * synchronously in the click (so it is never popup-blocked), the person pastes the
 * `<code>#<state>` Anthropic shows, it goes to `oauth-callback`, then `get-auth-status` is polled.
 * Codex: `codex-device-auth-url` gives a user code for auth.openai.com/codex/device and
 * `get-auth-status` is polled every 3 s until the person approves.
 * When the gateway does not have these endpoints (404, or a reply of the wrong shape) the caller's
 * classic flow runs instead.
 */

import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { authFilesApi } from '@/services/api';
import {
  CLAUDE_MANUAL_CODE_PATTERN,
  hubApi,
  isDeviceLogin,
  isHttpsUrl,
  isManualLogin,
  type HubAuthStatus,
} from '@/services/api/hub';
import { notifyAuthFilesChanged } from '@/features/authFiles/authFilesEvents';
import { getErrorMessage, isRecord } from '@/utils/helpers';

export type HubAddProvider = 'anthropic' | 'codex';

export const isHubAddProvider = (id: string): id is HubAddProvider =>
  id === 'anthropic' || id === 'codex';

export interface HubAddState {
  provider: HubAddProvider;
  phase: 'starting' | 'waiting' | 'submitting' | 'finishing' | 'success' | 'error' | 'expired';
  url?: string;
  state?: string;
  userCode?: string;
  expiresAt?: number;
  /** Claude: the browser refused the new tab, so the link is shown instead. */
  tabBlocked?: boolean;
  code: string;
  codeError?: string;
  email?: string;
  error?: string;
  /** Codex: device login is off or refused, so offer the classic localhost-paste login. */
  offerClassic?: boolean;
}

/** Claude's paste window on the gateway; Codex sends its own expires_in. */
const CLAUDE_WINDOW_SECONDS = 600;
const CODEX_WINDOW_SECONDS = 900;
const CODEX_POLL_MS = 3000;
const CLAUDE_POLL_MS = 2000;

const statusOf = (error: unknown) =>
  isRecord(error) && typeof error.status === 'number' ? error.status : undefined;

const providerType = (provider: HubAddProvider) => (provider === 'anthropic' ? 'claude' : 'codex');

interface UseHubAddFlowOptions {
  /** Runs the existing flow for this provider (endpoint missing, or "classic login"). */
  onClassic: (provider: HubAddProvider) => void;
  onAdded: () => void;
}

export function useHubAddFlow({ onClassic, onAdded }: UseHubAddFlowOptions) {
  const { t } = useTranslation();
  const [flow, setFlowState] = useState<HubAddState | null>(null);
  // Timers and async replies read the live flow from here, never from a render's closure.
  const flowRef = useRef<HubAddState | null>(null);
  const attemptRef = useRef(0);
  const pollTimerRef = useRef<number | null>(null);
  const lastAutoSubmitRef = useRef('');
  const callbacksRef = useRef({ onClassic, onAdded, t });
  useEffect(() => {
    callbacksRef.current = { onClassic, onAdded, t };
  });

  const setFlow = (next: HubAddState | null) => {
    flowRef.current = next;
    setFlowState(next);
  };

  /** Updates the flow only while `attempt` is still the current one. */
  const patch = (attempt: number, next: Partial<HubAddState>) => {
    if (attempt !== attemptRef.current || !flowRef.current) return;
    setFlow({ ...flowRef.current, ...next });
  };

  const stopPolling = () => {
    if (pollTimerRef.current !== null) window.clearTimeout(pollTimerRef.current);
    pollTimerRef.current = null;
  };

  const runClassic = (provider: HubAddProvider) => {
    setFlow(null);
    callbacksRef.current.onClassic(provider);
  };

  const finish = async (attempt: number, status: HubAuthStatus) => {
    stopPolling();
    let email = typeof status.email === 'string' ? status.email : '';
    if (!email && status.auth_id) {
      try {
        const { files } = await authFilesApi.list();
        const added = files.find((file) => file.name === status.auth_id);
        email = typeof added?.email === 'string' ? added.email : '';
      } catch {
        // The account is in; the email is only for the message.
      }
    }
    if (attempt !== attemptRef.current) return;
    patch(attempt, { phase: 'success', email });
    notifyAuthFilesChanged();
    callbacksRef.current.onAdded();
  };

  const poll = (attempt: number, state: string, delay: number) => {
    stopPolling();
    pollTimerRef.current = window.setTimeout(async () => {
      if (attempt !== attemptRef.current) return;
      const expiresAt = flowRef.current?.expiresAt;
      if (expiresAt && Date.now() > expiresAt) {
        patch(attempt, { phase: 'expired' });
        return;
      }
      try {
        const status = await hubApi.getAuthStatus(state);
        if (attempt !== attemptRef.current) return;
        if (status.status === 'ok') {
          await finish(attempt, status);
          return;
        }
        if (status.status === 'error') {
          patch(attempt, {
            phase: 'error',
            error: status.error || callbacksRef.current.t('hub_add.failed'),
            offerClassic: flowRef.current?.provider === 'codex',
          });
          return;
        }
      } catch (error) {
        if (attempt !== attemptRef.current) return;
        const code = statusOf(error);
        if (code === 404) {
          patch(attempt, { phase: 'expired' });
          return;
        }
        if (code === 401 || code === 403) {
          patch(attempt, { phase: 'error', error: getErrorMessage(error) });
          return;
        }
        // Network blips: keep waiting until the window closes.
      }
      poll(attempt, state, delay);
    }, delay);
  };

  const cancelPending = () => {
    const current = flowRef.current;
    if (current?.state && current.phase !== 'success') {
      void hubApi.cancel(current.state).catch(() => undefined);
    }
  };

  /**
   * Starts an add for `provider`. Must be called from the click handler: Claude's tab is opened
   * here, synchronously, and pointed at the login once the URL arrives.
   */
  const start = (provider: HubAddProvider) => {
    stopPolling();
    cancelPending();
    const attempt = ++attemptRef.current;
    lastAutoSubmitRef.current = '';
    setFlow({ provider, phase: 'starting', code: '' });
    const failed = () => callbacksRef.current.t('hub_add.failed');

    if (provider === 'anthropic') {
      const tab = window.open('', '_blank');
      if (tab) tab.opener = null;
      void (async () => {
        try {
          const login = await hubApi.startClaudeManual();
          if (attempt !== attemptRef.current) {
            tab?.close();
            return;
          }
          if (!isManualLogin(login)) {
            // An older gateway or the plain hub: no manual flow here.
            if (isRecord(login) && typeof login.state === 'string') {
              void hubApi.cancel(login.state).catch(() => undefined);
            }
            tab?.close();
            runClassic(provider);
            return;
          }
          if (!isHttpsUrl(login.url)) {
            tab?.close();
            void hubApi.cancel(login.state).catch(() => undefined);
            patch(attempt, {
              phase: 'error',
              error: callbacksRef.current.t('hub_add.unsafe_link'),
            });
            return;
          }
          const opened = Boolean(tab && !tab.closed);
          if (tab && opened) tab.location.href = login.url;
          patch(attempt, {
            phase: 'waiting',
            url: login.url,
            state: login.state,
            tabBlocked: !opened,
            expiresAt: Date.now() + (login.expires_in ?? CLAUDE_WINDOW_SECONDS) * 1000,
          });
        } catch (error) {
          tab?.close();
          if (attempt !== attemptRef.current) return;
          if (statusOf(error) === 404) {
            runClassic(provider);
            return;
          }
          patch(attempt, { phase: 'error', error: getErrorMessage(error, failed()) });
        }
      })();
      return;
    }

    void (async () => {
      try {
        const login = await hubApi.startCodexDevice();
        if (attempt !== attemptRef.current) return;
        if (!isDeviceLogin(login)) {
          if (isRecord(login) && typeof login.state === 'string') {
            void hubApi.cancel(login.state).catch(() => undefined);
          }
          runClassic(provider);
          return;
        }
        if (!isHttpsUrl(login.url)) {
          void hubApi.cancel(login.state).catch(() => undefined);
          patch(attempt, { phase: 'error', error: callbacksRef.current.t('hub_add.unsafe_link') });
          return;
        }
        patch(attempt, {
          phase: 'waiting',
          url: login.url,
          state: login.state,
          userCode: login.user_code,
          expiresAt: Date.now() + (login.expires_in ?? CODEX_WINDOW_SECONDS) * 1000,
        });
        poll(attempt, login.state, CODEX_POLL_MS);
      } catch (error) {
        if (attempt !== attemptRef.current) return;
        if (statusOf(error) === 404) {
          runClassic(provider);
          return;
        }
        // 500 "codex device code sign-in is not available ..." and friends.
        patch(attempt, {
          phase: 'error',
          error: getErrorMessage(error, failed()),
          offerClassic: true,
        });
      }
    })();
  };

  const submitCode = async (raw?: string) => {
    const current = flowRef.current;
    if (!current || current.provider !== 'anthropic' || !current.state) return;
    if (current.phase !== 'waiting') return;
    const { t: translate } = callbacksRef.current;
    const code = (raw ?? current.code).trim();
    if (!CLAUDE_MANUAL_CODE_PATTERN.test(code)) {
      setFlow({ ...current, codeError: translate('hub_add.claude_code_invalid') });
      return;
    }
    const attempt = attemptRef.current;
    const state = current.state;
    patch(attempt, { phase: 'submitting', codeError: undefined });
    try {
      await hubApi.submitClaudeCode(code, state);
      patch(attempt, { phase: 'finishing' });
      poll(attempt, state, CLAUDE_POLL_MS);
    } catch (error) {
      if (attempt !== attemptRef.current) return;
      const status = statusOf(error);
      if (status === 404) {
        patch(attempt, { phase: 'expired' });
      } else if (status === 409) {
        // Already accepted once; wait for the result.
        patch(attempt, { phase: 'finishing' });
        poll(attempt, state, CLAUDE_POLL_MS);
      } else {
        patch(attempt, {
          phase: 'waiting',
          codeError: getErrorMessage(error, translate('hub_add.failed')),
        });
      }
    }
  };

  /** Typing or pasting: a full `<code>#<state>` submits itself, once per distinct value. */
  const setCode = (value: string) => {
    if (!flowRef.current) return;
    setFlow({ ...flowRef.current, code: value, codeError: undefined });
    const trimmed = value.trim();
    if (CLAUDE_MANUAL_CODE_PATTERN.test(trimmed) && trimmed !== lastAutoSubmitRef.current) {
      lastAutoSubmitRef.current = trimmed;
      void submitCode(trimmed);
    }
  };

  /** "Classic login" from inside the steps. */
  const switchToClassic = () => {
    const current = flowRef.current;
    if (!current) return;
    stopPolling();
    cancelPending();
    attemptRef.current += 1;
    runClassic(current.provider);
  };

  /** Drops a finished, failed or expired flow so the next click starts fresh. */
  const dismissIfDone = () => {
    const phase = flowRef.current?.phase;
    if (phase === 'success' || phase === 'error' || phase === 'expired') {
      attemptRef.current += 1;
      stopPolling();
      setFlow(null);
    }
  };

  // Leaving the page stops polling and frees the hub's pending login.
  useEffect(
    () => () => {
      attemptRef.current += 1;
      if (pollTimerRef.current !== null) window.clearTimeout(pollTimerRef.current);
      const current = flowRef.current;
      if (current?.state && current.phase !== 'success') {
        void hubApi.cancel(current.state).catch(() => undefined);
      }
    },
    []
  );

  return { flow, start, setCode, submitCode, switchToClassic, dismissIfDone };
}

/** Emails already on the hub for this provider, for "log in with an account not listed". */
export function useHubAccountEmails(provider: HubAddProvider | null, refreshKey: unknown) {
  const [emails, setEmails] = useState<string[] | null>(null);
  useEffect(() => {
    if (!provider) return;
    let cancelled = false;
    authFilesApi
      .list()
      .then(({ files }) => {
        if (cancelled) return;
        const type = providerType(provider);
        setEmails(
          files
            .filter((file) => String(file.type ?? file.provider ?? '').toLowerCase() === type)
            .map((file) => (typeof file.email === 'string' ? file.email : ''))
            .filter(Boolean)
        );
      })
      .catch(() => {
        if (!cancelled) setEmails(null);
      });
    return () => {
      cancelled = true;
    };
  }, [provider, refreshKey]);
  return emails;
}
