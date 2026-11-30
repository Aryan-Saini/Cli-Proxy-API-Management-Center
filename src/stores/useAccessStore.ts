/**
 * Hub access level for the current session (my-changes).
 *
 * The real CLIProxyAPI hub has no `whoami`, so every session starts as admin. A gateway that
 * serves this dashboard to members answers `GET <base>/v0/management/whoami` with
 * `{"role":"member","label":"jp"}`; then admin-only pages and controls are hidden and the
 * gateway's 403 messages are remembered so they show as calm notices instead of errors.
 */

import { create } from 'zustand';

export type HubAccess = { role: 'admin' } | { role: 'member'; label: string };

const ADMIN: HubAccess = { role: 'admin' };
const MAX_FORBIDDEN_MESSAGES = 20;

interface AccessStoreState {
  access: HubAccess;
  /** Distinct messages from recent 403 responses, newest last. */
  forbiddenMessages: string[];
  setAccess: (access: HubAccess) => void;
  noteForbidden: (message: string) => void;
  reset: () => void;
}

export const useAccessStore = create<AccessStoreState>((set) => ({
  access: ADMIN,
  forbiddenMessages: [],
  setAccess: (access) => set({ access }),
  noteForbidden: (message) =>
    set((state) => {
      const text = message.trim();
      if (!text || state.forbiddenMessages.includes(text)) return state;
      return {
        forbiddenMessages: [...state.forbiddenMessages, text].slice(-MAX_FORBIDDEN_MESSAGES),
      };
    }),
  reset: () => set({ access: ADMIN, forbiddenMessages: [] }),
}));

export const useIsMember = () => useAccessStore((state) => state.access.role === 'member');

export const isMemberSession = () => useAccessStore.getState().access.role === 'member';

/** True when a member session shows text that carries a gateway 403 message. */
export const isForbiddenText = (text: string | null | undefined): boolean => {
  if (!text) return false;
  const { access, forbiddenMessages } = useAccessStore.getState();
  return access.role === 'member' && forbiddenMessages.some((message) => text.includes(message));
};

/** Reads `{role, label}` from a whoami body; anything else means admin. */
export const parseWhoami = (body: unknown): HubAccess => {
  if (!body || typeof body !== 'object') return ADMIN;
  const { role, label } = body as Record<string, unknown>;
  if (role !== 'member') return ADMIN;
  return { role: 'member', label: typeof label === 'string' && label.trim() ? label.trim() : '' };
};
