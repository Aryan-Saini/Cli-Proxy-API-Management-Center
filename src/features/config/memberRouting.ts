/**
 * my-changes: the routing settings a member session may edit on the Config page, read from the
 * v8 `GET /config` JSON and written back as a `PATCH /config` holding only changed routing keys.
 */

import { isRecord } from '@/utils/helpers';

type Strategy = 'round-robin' | 'weighted-round-robin' | 'fill-first';

export interface MemberRoutingForm {
  strategy: Strategy;
  sessionAffinity: boolean;
  sessionAffinityTTL: string;
  requestRetry: string;
  maxRetryCredentials: string;
  maxRetryInterval: string;
  disableCooling: boolean;
}

const STRATEGIES: readonly Strategy[] = ['round-robin', 'weighted-round-robin', 'fill-first'];

const child = (value: unknown, key: string): Record<string, unknown> => {
  const next = isRecord(value) ? value[key] : undefined;
  return isRecord(next) ? next : {};
};

const numberText = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? String(value) : '';

export function readMemberRoutingForm(raw: unknown): MemberRoutingForm {
  const routing = child(raw, 'routing');
  const retry = child(routing, 'retry');
  const cooldown = child(routing, 'cooldown');
  const strategy = STRATEGIES.find((item) => item === routing.strategy) ?? 'round-robin';
  return {
    strategy,
    sessionAffinity: routing['session-affinity'] === true,
    sessionAffinityTTL:
      typeof routing['session-affinity-ttl'] === 'string' ? routing['session-affinity-ttl'] : '',
    requestRetry: numberText(retry['request-retry']),
    maxRetryCredentials: numberText(retry['max-retry-credentials']),
    maxRetryInterval: numberText(retry['max-retry-interval']),
    disableCooling: cooldown['disable-cooling'] === true,
  };
}

export const INTEGER = /^-?\d+$/;

/** `{routing: {...}}` with only the changed keys, or null when nothing changed. */
export function buildMemberRoutingPatch(
  base: MemberRoutingForm,
  next: MemberRoutingForm
): { routing: Record<string, unknown> } | null {
  const routing: Record<string, unknown> = {};
  const retry: Record<string, unknown> = {};
  if (next.strategy !== base.strategy) routing.strategy = next.strategy;
  if (next.sessionAffinity !== base.sessionAffinity) {
    routing['session-affinity'] = next.sessionAffinity;
  }
  if (next.sessionAffinityTTL.trim() !== base.sessionAffinityTTL) {
    routing['session-affinity-ttl'] = next.sessionAffinityTTL.trim();
  }
  const numbers = [
    ['requestRetry', 'request-retry'],
    ['maxRetryCredentials', 'max-retry-credentials'],
    ['maxRetryInterval', 'max-retry-interval'],
  ] as const;
  for (const [field, key] of numbers) {
    const text = next[field].trim();
    if (text !== base[field] && INTEGER.test(text)) retry[key] = Number(text);
  }
  if (Object.keys(retry).length) routing.retry = retry;
  if (next.disableCooling !== base.disableCooling) {
    routing.cooldown = { 'disable-cooling': next.disableCooling };
  }
  return Object.keys(routing).length ? { routing } : null;
}
