import { useTranslation } from 'react-i18next';
import { EmptyState } from '@/components/ui/EmptyState';

/**
 * my-changes: shown in place of a page (or panel) whose data the member gateway refuses.
 * `message` is the gateway's own 403 text, kept as the quiet second line.
 */
export function MemberForbiddenState({ message }: { message?: string }) {
  const { t } = useTranslation();
  return <EmptyState title={t('member.not_available')} description={message || undefined} />;
}
