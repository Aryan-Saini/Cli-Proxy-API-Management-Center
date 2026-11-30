import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { MemberForbiddenState } from '@/components/common/MemberForbidden';
import { isForbiddenText } from '@/stores/useAccessStore';
import { apiClient } from '@/services/api';
import { useNotificationStore } from '@/stores';
import { getErrorMessage } from '@/utils/helpers';
import { CONFIG_TAB_ICONS } from './constants';
import { SectionCard } from './components/SectionCard';
import {
  SelectSetting,
  SettingList,
  TextSetting,
  ToggleSetting,
} from './components/fields/FieldPrimitives';
import {
  INTEGER,
  buildMemberRoutingPatch,
  readMemberRoutingForm,
  type MemberRoutingForm,
} from './memberRouting';
import styles from './MemberConfigPage.module.scss';

/**
 * my-changes: the Config page for member sessions. Only routing (strategy, session affinity,
 * retry, cooldown after quota errors) is editable here, read from `GET /config` and saved as one
 * `PATCH /config` holding just the changed `routing.*` keys. Model aliases and exclusions link to
 * their own editors. No YAML, keys, logging, network or management settings.
 */

export function MemberConfigPage() {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const [base, setBase] = useState<MemberRoutingForm | null>(null);
  const [form, setForm] = useState<MemberRoutingForm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const requestRef = useRef(0);

  const load = useCallback(async () => {
    const request = ++requestRef.current;
    setLoading(true);
    try {
      const raw = await apiClient.get<unknown>('/config');
      if (request !== requestRef.current) return;
      const next = readMemberRoutingForm(raw);
      setBase(next);
      setForm(next);
      setError(null);
    } catch (err: unknown) {
      if (request !== requestRef.current) return;
      setError(getErrorMessage(err, t('common.unknown_error')));
    } finally {
      if (request === requestRef.current) setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
    return () => {
      requestRef.current += 1;
    };
  }, [load]);

  const invalid = useMemo(() => {
    if (!form) return {};
    const check = (value: string) =>
      value.trim() && !INTEGER.test(value.trim()) ? t('member.whole_number') : undefined;
    return {
      requestRetry: check(form.requestRetry),
      maxRetryCredentials: check(form.maxRetryCredentials),
      maxRetryInterval: check(form.maxRetryInterval),
    };
  }, [form, t]);
  const hasInvalid = Object.values(invalid).some(Boolean);
  const routingPatch = base && form ? buildMemberRoutingPatch(base, form) : null;

  const save = async () => {
    if (!routingPatch || hasInvalid || saving) return;
    setSaving(true);
    try {
      await apiClient.patch('/config', routingPatch);
      showNotification(t('member.routing_saved'), 'success');
      await load();
    } catch (err: unknown) {
      showNotification(getErrorMessage(err, t('common.unknown_error')), 'error');
    } finally {
      setSaving(false);
    }
  };

  const update = (next: Partial<MemberRoutingForm>) =>
    setForm((prev) => (prev ? { ...prev, ...next } : prev));

  const NetworkIcon = CONFIG_TAB_ICONS.network;
  const PayloadIcon = CONFIG_TAB_ICONS.payload;
  const disabled = loading || saving;
  const net = 'config_management.visual.sections.network';

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>{t('config_management.title')}</h1>
        <p className={styles.meta}>{t('member.config_meta')}</p>
      </header>

      {error && isForbiddenText(error) ? (
        <MemberForbiddenState message={error} />
      ) : error ? (
        <div className="error-box" role="alert">
          {error}
        </div>
      ) : null}

      {form && (
        <SectionCard icon={<NetworkIcon size={16} />} title={t('member.routing_title')}>
          <SettingList>
            <SelectSetting
              fieldId="routingStrategy"
              label={t(`${net}.routing_strategy`)}
              value={form.strategy}
              options={[
                { value: 'round-robin', label: t(`${net}.strategy_round_robin`) },
                {
                  value: 'weighted-round-robin',
                  label: t(`${net}.strategy_weighted_round_robin`),
                },
                { value: 'fill-first', label: t(`${net}.strategy_fill_first`) },
              ]}
              disabled={disabled}
              onChange={(strategy) => update({ strategy })}
            />
            <TextSetting
              fieldId="routingSessionAffinityTTL"
              size="sm"
              label={t(`${net}.session_affinity_ttl`)}
              placeholder="1h"
              value={form.sessionAffinityTTL}
              disabled={disabled}
              onChange={(sessionAffinityTTL) => update({ sessionAffinityTTL })}
            />
            <TextSetting
              fieldId="requestRetry"
              size="sm"
              type="number"
              label={t(`${net}.request_retry`)}
              placeholder="3"
              value={form.requestRetry}
              error={invalid.requestRetry}
              disabled={disabled}
              onChange={(requestRetry) => update({ requestRetry })}
            />
            <TextSetting
              fieldId="maxRetryCredentials"
              size="sm"
              type="number"
              label={t(`${net}.max_retry_credentials`)}
              description={t(`${net}.max_retry_credentials_hint`)}
              placeholder="0"
              value={form.maxRetryCredentials}
              error={invalid.maxRetryCredentials}
              disabled={disabled}
              onChange={(maxRetryCredentials) => update({ maxRetryCredentials })}
            />
            <TextSetting
              fieldId="maxRetryInterval"
              size="sm"
              type="number"
              label={t(`${net}.max_retry_interval`)}
              description={t(`${net}.max_retry_interval_hint`)}
              placeholder="30"
              value={form.maxRetryInterval}
              error={invalid.maxRetryInterval}
              disabled={disabled}
              onChange={(maxRetryInterval) => update({ maxRetryInterval })}
            />
          </SettingList>
          <SettingList>
            <ToggleSetting
              fieldId="routingSessionAffinity"
              label={t(`${net}.session_affinity`)}
              checked={form.sessionAffinity}
              disabled={disabled}
              onChange={(sessionAffinity) => update({ sessionAffinity })}
            />
            <ToggleSetting
              fieldId="disableCooling"
              label={t('member.quota_exceeded_label')}
              description={t('member.quota_exceeded_desc')}
              checked={form.disableCooling}
              disabled={disabled}
              onChange={(disableCooling) => update({ disableCooling })}
            />
          </SettingList>
          <div className={styles.saveRow}>
            <Button
              onClick={() => void save()}
              loading={saving}
              disabled={disabled || !routingPatch || hasInvalid}
            >
              {t('common.save')}
            </Button>
            {routingPatch && !saving && (
              <Button variant="secondary" onClick={() => setForm(base)}>
                {t('common.cancel')}
              </Button>
            )}
          </div>
        </SectionCard>
      )}

      <SectionCard icon={<PayloadIcon size={16} />} title={t('member.models_title')}>
        <div className={styles.links}>
          <Link to="/auth-files/oauth-model-alias" className={styles.link}>
            {t('oauth_model_alias.title')} →
          </Link>
          <Link to="/auth-files/oauth-excluded" className={styles.link}>
            {t('oauth_excluded.title')} →
          </Link>
        </div>
      </SectionCard>
    </div>
  );
}
