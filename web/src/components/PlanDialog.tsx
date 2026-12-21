import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';
import { Modal } from './Modal';
import { ChevronDown } from 'lucide-react';

export const SYNCA_APP_STORE_URL = 'https://apps.apple.com/cn/app/synca-灵感记录-即刻同步/id6761647007';

export function PlanContent({ showStorage = true }: { showStorage?: boolean } = {}) {
  const { t, i18n } = useTranslation();
  const { accessStatus: status } = useAuth();
  const paid = status?.isUnlimited === true;
  const storage = status?.storage;
  const currentCapacity = storage ? t(paid ? 'storage.current_paid_capacity' : 'storage.current_free_capacity', { capacity: formatStorageBytes(storage.limitBytes, i18n.language), days: storage.retentionDays }) : t(paid ? 'storage.paid_capacity' : 'storage.free_benefits');
  const fileBenefit = paid && storage
    ? t('storage.current_paid_files', { size: formatStorageBytes(storage.fileLimitBytes, i18n.language) })
    : t('storage.paid_files');
  const benefits = <ul>
    <li>{t('access.unlock_benefit_unlimited')}</li>
    <li>{fileBenefit}</li>
    <li>{paid ? currentCapacity : t('storage.paid_capacity')}</li>
    <li>{t('access.unlock_benefit_ai')}</li>
  </ul>;
  const download = <a className="plan-download-link" href={SYNCA_APP_STORE_URL} target="_blank" rel="noopener noreferrer">{t('access.download_to_purchase')}</a>;
  return <div className="storage-plans">
      {showStorage && <StorageUsage />}
      {!status ? <p role="status">{t('access.status_load_failed')}</p> : <>
        <section className={paid ? 'storage-plan-paid' : undefined}>
          <div className="plan-card-header"><h4>{paid ? 'Synca Pro' : t('access.current_plan_title')}</h4>{paid && <span className="plan-activated">{t('polish.activated')}</span>}</div>
          {paid ? <>{benefits}
          </> : <>
            <ul><li>{t('access.current_daily_rule', { count: status.todayLimit })}</li><li>{t('storage.free_types')}</li><li>{currentCapacity}</li></ul>
          </>}
        </section>
        {!paid && <section className="storage-plan-paid">
          <div className="plan-card-header"><h4>{t('access.unlock_title')}</h4></div>{benefits}
          <div className="plan-price-line">
            <strong className="plan-price">¥98</strong>
            <span className="plan-purchase-kind">{t('access.buyout_label')}</span>
          </div>
          <p className="plan-price-note">{t('access.mainland_price_note')}</p>
          {download}
        </section>}

      </>}
    </div>;
}

export function PlanDialog({ onClose, reason }: { onClose: () => void; reason?: 'upload' | 'quota' }) {
  const { t } = useTranslation();
  const title = reason === 'quota' ? 'access.limit_reached_title' : reason === 'upload' ? 'storage.paid_title' : 'access.center_title';
  return <Modal size="standard" scrollBody title={t(title)} message={reason ? t('review.page.' + reason) : ''} onCancel={onClose} onConfirm={onClose} confirmText={t(reason ? 'review.page.back_to_records' : 'common.ok')} hideCancel hideActions={!reason} neutral>
    {reason ? <details className="account-benefits plan-disclosure"><summary>{t('review.page.benefits')}<ChevronDown size={16} aria-hidden="true" /></summary><PlanContent /></details> : <PlanContent />}
  </Modal>;
}

export function AccountPlanLabel() {
  const { t, i18n } = useTranslation();
  const { accessStatus: status } = useAuth();
  if (!status) return t('access.status_load_failed');
  if (status.isTrial || status.plan === 'trial') {
    return status.daysLeft == null ? t('review.page.trial') : t('review.page.trial_remaining', {days: status.daysLeft});
  }
  if (!status.isUnlimited) return t('access.free_title');
  if (status.unlimitedSource === 'lifetime') return t('review.page.lifetime');
  const plan = status.storeProductId === 'org.haerth.synca.unlimited.monthly' ? t('access.purchased_monthly')
    : status.storeProductId === 'org.haerth.synca.unlimited.yearly' ? t('access.purchased_yearly') : 'Synca Pro';
  if (status.unlimitedSource === 'subscription' && status.subscriptionExpiresAt) {
    const expiry = new Date(status.subscriptionExpiresAt);
    if (Number.isFinite(expiry.getTime())) {
      return t('review.page.subscription', { plan, date: expiry.toLocaleDateString(i18n.language) });
    }
  }
  return plan;
}

export function StorageUsage() {
  const { t, i18n } = useTranslation();
  const { accessStatus } = useAuth();
  const storage = accessStatus?.storage;
  if (!storage) return null;
  const nearlyFull = storage.limitBytes > 0 && storage.usedBytes >= storage.limitBytes * 0.8;
  return <div className="account-storage">
    <div className="account-storage-label"><span>{t('storage.used')}</span><span>{formatStorageBytes(storage.usedBytes, i18n.language)} / {formatStorageBytes(storage.limitBytes, i18n.language)}</span></div>
    <progress aria-label={t('storage.used')} value={Math.max(0, Math.min(storage.usedBytes, storage.limitBytes))} max={Math.max(1, storage.limitBytes)} />
    {nearlyFull && <small role="status">{t(storage.usedBytes >= storage.limitBytes ? 'storage.at_limit' : 'storage.nearly_full')}</small>}
  </div>;
}

function formatStorageBytes(value: number, language: string) {
  const unit = value >= 1073741824 ? 'GB' : value >= 1048576 ? 'MB' : 'KB';
  const divisor = unit === 'GB' ? 1073741824 : unit === 'MB' ? 1048576 : 1024;
  return `${new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(value / divisor)} ${unit}`;
}
