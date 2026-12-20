import { useMutation, useQuery } from '@tanstack/react-query';
import { ChevronRight, Download, Eye, Paperclip, Store, X } from 'lucide-react';
import { useState } from 'react';
import { donationData, type Kind, type PromiseRow, promiseState } from '@/lib/data/donation';
import { type OpenedFile, openFile, previewKind } from '@/lib/data/files';
import { dateLabel, money } from '@/lib/finance';
import { type PayRow, payLabel, payStatus, tone } from './model';

export const Badge = ({ status }: { status: string }) => (
  <span className={`dn-status ${tone(status)}`}>{status}</span>
);
export const Facts = ({ items }: { items: [string, string | null | undefined][] }) => (
  <dl className="dn-facts">
    {items
      .filter(([, v]) => v)
      .map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
  </dl>
);
const names: Record<string, string> = {
  donation_promise_created: 'Promise created',
  sponsorship_promise_created: 'Promise created',
  donation_promise_cancelled: 'Outstanding promise cancelled',
  sponsorship_promise_cancelled: 'Outstanding promise cancelled',
  promise_corrected: 'Promise corrected',
  donation_recorded: 'Payment recorded',
  sponsorship_recorded: 'Payment recorded',
  donation_verified: 'Payment confirmed',
  sponsorship_verified: 'Payment confirmed',
  donation_rejected: 'Payment rejected',
  sponsorship_rejected: 'Payment rejected',
  donation_promise_auto_cancelled: 'Promise cancelled automatically',
  claim_submitted: 'Claim submitted',
  claim_resubmitted: 'Claim resubmitted',
  claim_returned: 'Claim returned',
  claim_rejected: 'Claim rejected',
  claim_settled: 'Claim settled',
  expense_recorded: 'Payment recorded',
  expense_verified: 'Payment verified',
  expense_rejected: 'Payment rejected',
  correction_reversal: 'Reversed by a correction',
  correction_replacement: 'Replaced by a correction',
  vendor_payment_declared: 'Vendor payment declared',
  vendor_payment_confirmed: 'Vendor payment confirmed',
};
const actionLabel = (a: string) => names[a] ?? a.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
export function History({ id, uid, role }: { id: string; uid: string; role: string }) {
  const history = useQuery({
    queryKey: ['dn-history', uid, role, id],
    queryFn: () => donationData.history(id),
  });
  return (
    <section className="dn-block">
      <h3>History</h3>
      {history.isPending ? (
        <p>Loading history…</p>
      ) : history.error ? (
        <p role="alert">{history.error.message}</p>
      ) : history.data?.length ? (
        <ol className="dn-timeline">
          {history.data.map((h) => (
            <li key={h.id}>
              <b>{actionLabel(h.action)}</b>
              <span>
                {new Date(h.changed_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}
                {h.reason && ` · ${h.reason}`}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p>No history is visible to your account.</p>
      )}
    </section>
  );
}

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

// Evidence opens through the file-access function: a fresh short-lived signed URL per click.
export function Evidence({ files }: { files: { id: string; file_kind: string; filename: string }[] }) {
  const [shown, setShown] = useState<OpenedFile & { id: string }>();
  const preview = useMutation({
    mutationFn: async (id: string) => ({ ...(await openFile(id, 'inline')), id }),
    onSuccess: setShown,
  });
  const download = useMutation({
    mutationFn: (id: string) => openFile(id, 'download'),
    onSuccess: (f) => window.location.assign(f.url),
  });
  const error = preview.error ?? download.error;
  if (!files.length) return <p>No attachment is on record.</p>;
  const kind = shown ? previewKind(shown.mime_type) : 'other';
  return (
    <>
      <ul className="dn-files">
        {files.map((f) => (
          <li key={f.id}>
            <Paperclip />
            <span>
              <b>{f.filename}</b>
              <small>{f.file_kind.replace(/_/g, ' ')}</small>
            </span>
            <button
              type="button"
              className="icon-btn"
              aria-label={`Preview ${f.filename}`}
              disabled={preview.isPending}
              onClick={() => preview.mutate(f.id)}
            >
              <Eye />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label={`Download ${f.filename}`}
              disabled={download.isPending}
              onClick={() => download.mutate(f.id)}
            >
              <Download />
            </button>
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error.message}</p>}
      {shown && (
        <div className="dn-preview">
          <div className="bar">
            <b>{shown.filename}</b>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close preview"
              onClick={() => setShown(undefined)}
            >
              <X />
            </button>
          </div>
          {kind === 'image' ? (
            // biome-ignore lint/performance/noImgElement: a short-lived signed URL cannot go through the image optimiser
            <img src={shown.url} alt={shown.filename} referrerPolicy="no-referrer" />
          ) : kind === 'pdf' ? (
            <object data={shown.url} type="application/pdf" aria-label={shown.filename}>
              <p>This browser cannot show the PDF here. Use Download.</p>
            </object>
          ) : (
            <p>No preview is available for this file type. Use Download.</p>
          )}
        </div>
      )}
    </>
  );
}

function PaymentLinks({ rows, open }: { rows: PayRow[]; open: (r: PayRow) => void }) {
  return (
    <div className="dn-links">
      {rows.map((r) => (
        <button type="button" key={r.id} onClick={() => open(r)}>
          <span>
            <b>{money(r.amount)}</b> · {payLabel(r)}
            <small>{dateLabel(r.date)}</small>
          </span>
          <Badge status={payStatus(r)} />
          <ChevronRight />
        </button>
      ))}
    </div>
  );
}

export function PromiseDetail({
  kind,
  p,
  uid,
  role,
  payments,
  openPayment,
}: {
  kind: Kind;
  p: PromiseRow;
  uid: string;
  role: string;
  payments: PayRow[];
  openPayment: (r: PayRow) => void;
}) {
  const state = promiseState(p);
  const linked = payments.filter((r) => r.promise === p.promise_id);
  const waiting = linked.filter((r) => r.pending);
  const history = linked.filter((r) => !r.pending);
  return (
    <>
      <div className="dn-hero-card">
        <span>Promised by {p.party}</span>
        <strong>{money(p.promised_paise)}</strong>
        <Badge status={state} />
        <div className="dn-progress wide" role="img" aria-label={`${state}`}>
          <i style={{ width: `${Math.min(100, (p.fulfilled_paise / p.promised_paise) * 100)}%` }} />
        </div>
      </div>
      <div className="dn-tiles">
        <div>
          <span>Confirmed</span>
          <b>{money(p.fulfilled_paise)}</b>
        </div>
        <div>
          <span>Outstanding</span>
          <b>{money(p.open_paise)}</b>
        </div>
        <div>
          <span>Pending verification</span>
          <b>{money(p.pending_paise)}</b>
        </div>
        <div>
          <span>Promise date</span>
          <b>{dateLabel(p.promised_on)}</b>
        </div>
      </div>
      <section className="dn-block">
        <h3>Promise information</h3>
        <Facts
          items={[
            [kind === 'donation' ? 'Donor' : 'Sponsor', p.party],
            ['Created', p.source === 'with_receipt' ? 'With a payment' : 'Recorded as a promise'],
            ['Cancelled', p.cancelled_at ? dateLabel(p.cancelled_at.slice(0, 10)) : null],
            ['Cancellation reason', p.cancellation_reason],
          ]}
        />
      </section>
      {waiting.length > 0 && (
        <section className="dn-block">
          <h3>Awaiting verification</h3>
          <p>Not counted in the confirmed or outstanding amounts until the Treasurer confirms them.</p>
          <PaymentLinks rows={waiting} open={openPayment} />
        </section>
      )}
      <section className="dn-block">
        <h3>Payment history</h3>
        {history.length ? (
          <PaymentLinks rows={history} open={openPayment} />
        ) : (
          <p>No confirmed payment has been recorded against this promise.</p>
        )}
        <p className="dn-hint">
          Confirmed {money(p.fulfilled_paise)} after corrections and replacements. Rejected payments and
          reversed originals do not count.
        </p>
      </section>
      <History id={p.promise_id} uid={uid} role={role} />
    </>
  );
}

export function PaymentDetail({
  kind,
  r,
  uid,
  role,
  promise,
  openPromise,
}: {
  kind: Kind;
  r: PayRow;
  uid: string;
  role: string;
  promise?: PromiseRow;
  openPromise: (p: PromiseRow) => void;
}) {
  const p = r.record;
  const status = payStatus(r);
  return (
    <>
      <div className="dn-hero-card">
        <span>{r.party}</span>
        <strong className={r.amount < 0 ? 'negative' : r.pending || r.rejected ? '' : 'positive'}>
          {money(r.amount)}
        </strong>
        <Badge status={status} />
      </div>
      {r.pending && (
        <div className="dn-info warn" role="note">
          <span>Awaiting Treasurer verification. It does not yet count in confirmed totals.</span>
        </div>
      )}
      {r.rejected && (
        <div className="dn-info warn" role="note">
          <span>
            Rejected{p.rejected_by_name ? ` by ${p.rejected_by_name}` : ''}
            {p.rejected_at ? ` on ${dateLabel(p.rejected_at.slice(0, 10))}` : ''}
            {p.rejection_reason ? `: ${p.rejection_reason}.` : '.'} It never reached committee funds or the
            promise.
          </span>
        </div>
      )}
      {r.superseded && (
        <div className="dn-info" role="note">
          <span>This payment was corrected. The replacement is the amount that counts.</span>
        </div>
      )}
      {r.direct && (
        <section className="dn-block">
          <h3>Direct vendor contribution</h3>
          <div className="dn-info" role="note">
            <Store />
            <span>Posted as a {kind} and an expense together. Committee Bank and Cash are unchanged.</span>
          </div>
          <Facts
            items={[
              ['Vendor', r.vendor],
              ['Budget category', r.category],
            ]}
          />
        </section>
      )}
      <section className="dn-block">
        <h3>Payment information</h3>
        <Facts
          items={[
            [kind === 'donation' ? 'Donor' : 'Sponsor', r.party],
            ['Date', dateLabel(r.date)],
            ['Payment method', r.method ? payLabel({ ...r, direct: false }) : null],
            ['Paid to', r.direct ? 'Vendor directly' : 'Committee'],
            ['Payment reference', p.payment_reference],
            ['Recorded by', p.recorded_by_name],
            ['Recorded', when(p.recorded_at)],
            ['Cash received by', p.cash_collector_name],
            ['Evidence exception', p.evidence_exception_reason],
          ]}
        />
      </section>
      <section className="dn-block">
        <h3>Verification</h3>
        {p.verified_at ? (
          <Facts
            items={[
              ['Confirmed by', p.verified_by_name],
              ['Confirmed on', when(p.verified_at)],
            ]}
          />
        ) : (
          <p>
            {r.rejected
              ? 'This payment was not confirmed.'
              : r.pending
                ? 'Not yet verified.'
                : 'Posted without a separate verification step.'}
          </p>
        )}
      </section>
      {(p.correction_reason || r.entry !== 'original') && (
        <section className="dn-block">
          <h3>Correction</h3>
          <Facts
            items={[
              [
                'Type',
                r.entry === 'reversal'
                  ? 'Reverses an earlier payment'
                  : r.entry === 'replacement'
                    ? 'Replaces an earlier payment'
                    : 'Corrected by a later entry',
              ],
              ['Reason', p.correction_reason],
              ['Corrected on', p.corrected_at ? when(p.corrected_at) : null],
            ]}
          />
        </section>
      )}
      {!promise && r.promise && (
        <section className="dn-block">
          <h3>Linked promise</h3>
          <p>The promise for this payment is not in the current list.</p>
        </section>
      )}
      {promise && (
        <section className="dn-block">
          <h3>Linked promise</h3>
          <div className="dn-links">
            <button type="button" onClick={() => openPromise(promise)}>
              <span>
                <b>{money(promise.promised_paise)}</b> promised by {promise.party}
                <small>
                  {promiseState(promise)} · {money(promise.open_paise)} outstanding
                  {promise.source === 'with_receipt' ? ' · created with a payment' : ''}
                </small>
              </span>
              <ChevronRight />
            </button>
          </div>
        </section>
      )}
      <section className="dn-block">
        <h3>Supporting evidence</h3>
        <Evidence key={r.id} files={p.attachments} />
      </section>
      <History id={r.id} uid={uid} role={role} />
    </>
  );
}
