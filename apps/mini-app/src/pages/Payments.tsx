import { useQuery } from 'react-query';
import { Link } from 'react-router-dom';
import { useApi, CURRENCY_SYMBOLS } from '../api';
import { useI18n } from '../i18n';
import { Icon } from '../Icon';
import { formatGameDateTime } from '../lib/datetime';
import { amountText } from '../lib/price';

function formatMoney(amount: number, currency: string): string {
  const symbol = CURRENCY_SYMBOLS[currency as keyof typeof CURRENCY_SYMBOLS] ?? currency;
  return `${symbol}${amountText(amount)}`;
}

export function PaymentsPage() {
  const api = useApi();
  const { t, lang } = useI18n();

  const myQ = useQuery(['payments', 'mine'], () => api.listMyPayments());

  const unpaid = (myQ.data ?? []).filter((p) => !p.isPaid);

  return (
    <div className="paymentsPage">
      <header className="page-header">
        <div className="page-header-icon">
          <Icon name="wallet-01" size={20} />
        </div>
        <div>
          <h1 className="page-header-title">{t('payments.title')}</h1>
        </div>
      </header>

      {unpaid.length > 0 && (
        <div className="card paymentsUnpaid">
          <h2 className="formSection-title">
            <span className="formSection-num">
              <Icon name="bell-dot" size={12} />
            </span>
            {t('payments.unpaid')}
          </h2>
          {unpaid.map((p) => (
            <Link
              key={p.id}
              to={`/games/${p.game.id}`}
              className="paymentsUnpaid-row"
              data-analytics-label={`payments-unpaid-${p.id}`}
            >
              <span className="paymentsUnpaid-amount">
                {formatMoney(p.amount, p.currency)}
              </span>
              <span className="paymentsUnpaid-info">
                <span className="paymentsUnpaid-venue">{p.game.venue.name}</span>
                <span className="paymentsUnpaid-when">
                  {formatGameDateTime(p.game.startAt, { locale: lang })}
                </span>
              </span>
            </Link>
          ))}
        </div>
      )}

      {myQ.isLoading && <div className="skeleton" style={{ height: 120, borderRadius: 12 }} />}

      {!myQ.isLoading && (myQ.data ?? []).length === 0 && (
        <div className="empty-state">
          <div className="empty-state-icon">
            <Icon name="credit-card" size={24} />
          </div>
          <div className="empty-state-title">No payments yet</div>
        </div>
      )}

      <div className="paymentsList">
        {(myQ.data ?? []).map((p) => (
          <article key={p.id} className="paymentItem">
            <span
              className={`paymentItem-pill ${
                p.method === 'CASH'
                  ? 'isCash'
                  : p.method === 'BANK'
                    ? 'isBank'
                    : p.isPaid
                      ? 'isPaid'
                      : 'isUnpaid'
              }`}
            >
              {p.method === 'CASH' ? (
                <>
                  <Icon name="dollar-01" size={11} />
                  {t('payments.paidCash')}
                </>
              ) : p.method === 'BANK' ? (
                <>
                  <Icon name="credit-card" size={11} />
                  {t('payments.paidBank')}
                </>
              ) : p.isPaid ? (
                t('payments.paid')
              ) : (
                t('payments.unpaid')
              )}
            </span>
            <div className="paymentItem-info">
              <div className="paymentItem-venue">{p.game.venue.name}</div>
              <div className="paymentItem-meta">
                {formatMoney(p.amount, p.currency)} ·{' '}
                {formatGameDateTime(p.game.startAt, { locale: lang })}
              </div>
            </div>
            <Link to={`/games/${p.game.id}`} className="btn btn-ghost">
              <Icon name="arrow-right-01" size={14} />
            </Link>
          </article>
        ))}
      </div>
    </div>
  );
}