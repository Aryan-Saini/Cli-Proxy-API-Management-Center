import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/ui/Modal';
import { IconExternalLink } from '@/components/ui/icons';
import { isHttpsUrl } from '@/services/api/hub';
import type { HubAddState } from '../hooks/useHubAddFlow';
import { CopyButton } from './CopyButton';
import { DialogTitle, type DialogHeading } from './OAuthFlowDialog';
import flowStyles from './OAuthFlowDialog.module.scss';
import styles from './HubAddDialog.module.scss';

/**
 * my-changes: the member add flow for Claude (paste the code) and Codex (device code), laid out
 * as inline numbered steps. Text only status, no spinners or repainting animation.
 */
export interface HubAddDialogProps {
  open: boolean;
  heading: DialogHeading;
  flow: HubAddState;
  /** Emails of this provider already on the hub; null while loading or unavailable. */
  emails: string[] | null;
  onCodeChange: (value: string) => void;
  onSubmitCode: () => void;
  onRetry: () => void;
  onClassic: () => void;
  onViewAuthFiles: () => void;
  onClose: () => void;
}

const formatLeft = (ms: number) => {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
};

/** Seconds left on the hub's login window; ticks once a second while the dialog is open. */
function Countdown({ expiresAt }: { expiresAt?: number }) {
  const { t } = useTranslation();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!expiresAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);
  if (!expiresAt) return null;
  return (
    <span className={styles.countdown}>
      {t('hub_add.time_left', { time: formatLeft(expiresAt - now) })}
    </span>
  );
}

function OnHub({ emails }: { emails: string[] | null }) {
  const { t } = useTranslation();
  if (emails === null) return null;
  return (
    <p className={styles.onHub}>
      {emails.length > 0
        ? t('hub_add.on_hub', { emails: emails.join(' · ') })
        : t('hub_add.on_hub_none')}
    </p>
  );
}

export function HubAddDialog(props: HubAddDialogProps) {
  const { open, heading, onClose } = props;
  return (
    <Modal
      open={open}
      onClose={onClose}
      width={500}
      className={flowStyles.dialog}
      title={<DialogTitle {...heading} />}
    >
      <div className={flowStyles.stack}>
        <OnHub emails={props.emails} />
        <HubAddBody {...props} />
      </div>
    </Modal>
  );
}

function HubAddBody(props: HubAddDialogProps) {
  const { t } = useTranslation();
  const { flow, onRetry, onViewAuthFiles } = props;

  if (flow.phase === 'starting') {
    return (
      <p className={flowStyles.hint} role="status">
        {t('hub_add.starting')}
      </p>
    );
  }

  if (flow.phase === 'success') {
    return (
      <div className={flowStyles.stack} role="status">
        <p className={styles.success}>
          {flow.email ? t('hub_add.success', { email: flow.email }) : t('hub_add.success_unknown')}
        </p>
        <div className={styles.actions}>
          <button type="button" className={flowStyles.secondary} onClick={onViewAuthFiles}>
            {t('auth_login.view_auth_files')}
          </button>
          <button type="button" className={flowStyles.primary} onClick={onRetry}>
            {t('auth_login.login_another_account')}
          </button>
        </div>
      </div>
    );
  }

  if (flow.phase === 'error' || flow.phase === 'expired') {
    return (
      <div className={flowStyles.stack}>
        <div className={flowStyles.alert} role="alert">
          {flow.phase === 'expired' ? t('hub_add.expired') : flow.error}
        </div>
        <div className={styles.actions}>
          <button type="button" className={flowStyles.primary} onClick={onRetry}>
            {t('hub_add.retry')}
          </button>
          {flow.offerClassic && (
            <button type="button" className={flowStyles.secondary} onClick={props.onClassic}>
              {t('hub_add.classic_login')}
            </button>
          )}
        </div>
      </div>
    );
  }

  return flow.provider === 'anthropic' ? <ClaudeSteps {...props} /> : <CodexSteps {...props} />;
}

function ClaudeSteps({ flow, onCodeChange, onSubmitCode }: HubAddDialogProps) {
  const { t } = useTranslation();
  const inputId = useId();
  const feedbackId = useId();
  const busy = flow.phase === 'submitting' || flow.phase === 'finishing';
  // Never link, copy or open anything but https (the hook already refuses other links).
  const url = isHttpsUrl(flow.url) ? flow.url : '';

  return (
    <ol className={flowStyles.steps}>
      <li className={flowStyles.step}>
        <span className={flowStyles.stepIndex} aria-hidden="true" />
        <div className={flowStyles.stepBody}>
          {flow.tabBlocked && url ? (
            <span className={flowStyles.stepTitle}>
              {t('hub_add.claude_tab_blocked')}{' '}
              <a
                className={flowStyles.inlineLink}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t('hub_add.claude_open_login')}
                <IconExternalLink size={11} aria-hidden="true" />
              </a>
            </span>
          ) : (
            <span className={flowStyles.stepTitle}>{t('hub_add.claude_opened')}</span>
          )}
          <p className={styles.inlineNote}>
            {t('hub_add.claude_other_account')}{' '}
            {url && <CopyButton value={url} label={t('hub_add.copy_login_link')} showLabel />}{' '}
            {t('hub_add.into_private_window')}
          </p>
        </div>
      </li>
      <li className={flowStyles.step}>
        <span className={flowStyles.stepIndex} aria-hidden="true" />
        <div className={flowStyles.stepBody}>
          <span className={flowStyles.stepTitle}>{t('hub_add.claude_authorize')}</span>
        </div>
      </li>
      <li className={flowStyles.step}>
        <span className={flowStyles.stepIndex} aria-hidden="true" />
        <div className={flowStyles.stepBody}>
          <label className={flowStyles.stepTitle} htmlFor={inputId}>
            {t('hub_add.claude_paste')}
          </label>
          <form
            className={flowStyles.callbackRow}
            onSubmit={(event) => {
              event.preventDefault();
              onSubmitCode();
            }}
          >
            <input
              id={inputId}
              className={`input ${flowStyles.callbackInput}`}
              value={flow.code}
              onChange={(event) => onCodeChange(event.target.value)}
              placeholder={t('hub_add.claude_code_placeholder')}
              disabled={busy}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={Boolean(flow.codeError)}
              aria-describedby={flow.codeError ? feedbackId : undefined}
            />
            <button type="submit" className={flowStyles.primary} disabled={busy || !flow.code}>
              {t('hub_add.add')}
            </button>
          </form>
          <p className={styles.statusLine} role="status" aria-live="polite">
            {flow.phase === 'submitting'
              ? t('hub_add.submitting')
              : flow.phase === 'finishing'
                ? t('hub_add.finishing')
                : null}
            <Countdown expiresAt={flow.expiresAt} />
          </p>
          {flow.codeError && (
            <p id={feedbackId} className={flowStyles.feedbackError} role="alert">
              {flow.codeError}
            </p>
          )}
        </div>
      </li>
    </ol>
  );
}

function CodexSteps({ flow, onClassic }: HubAddDialogProps) {
  const { t } = useTranslation();
  // Never link, copy or open anything but https (the hook already refuses other links).
  const url = isHttpsUrl(flow.url) ? flow.url : '';
  return (
    <>
      <ol className={flowStyles.steps}>
        <li className={flowStyles.step}>
          <span className={flowStyles.stepIndex} aria-hidden="true" />
          <div className={flowStyles.stepBody}>
            <span className={flowStyles.stepTitle}>{t('hub_add.codex_your_code')}</span>
            <div className={flowStyles.codeRow}>
              <output className={styles.userCode} aria-label={t('hub_add.codex_your_code')}>
                {flow.userCode}
              </output>
              <CopyButton value={flow.userCode ?? ''} label={t('hub_add.copy_code')} showLabel />
            </div>
          </div>
        </li>
        <li className={flowStyles.step}>
          <span className={flowStyles.stepIndex} aria-hidden="true" />
          <div className={flowStyles.stepBody}>
            <div className={styles.actions}>
              <button
                type="button"
                className={flowStyles.primary}
                disabled={!url}
                onClick={() => url && window.open(url, '_blank', 'noopener,noreferrer')}
              >
                {t('hub_add.codex_open_login')}
                <IconExternalLink size={14} aria-hidden="true" />
              </button>
            </div>
            <span className={flowStyles.stepHint}>{t('hub_add.codex_approve')}</span>
          </div>
        </li>
        <li className={flowStyles.step}>
          <span className={flowStyles.stepIndex} aria-hidden="true" />
          <div className={flowStyles.stepBody}>
            <p className={styles.statusLine} role="status" aria-live="polite">
              {t('hub_add.codex_waiting')} <Countdown expiresAt={flow.expiresAt} />
            </p>
          </div>
        </li>
      </ol>
      <p className={styles.inlineNote}>
        {t('hub_add.codex_device_note')}{' '}
        <button type="button" className={styles.linkButton} onClick={onClassic}>
          {t('hub_add.classic_login')}
        </button>
        .
      </p>
    </>
  );
}
