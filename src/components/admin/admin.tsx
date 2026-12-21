'use client';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  Calendar,
  Check,
  ChevronRight,
  CircleUserRound,
  Copy,
  History,
  Pencil,
  Plus,
  Search,
  Settings,
  UserRound,
  Wallet,
} from 'lucide-react';
import { useState } from 'react';
import {
  type AdminUser,
  adminCommands,
  adminData,
  fixedRules,
  MAX_ADMINS,
  type NewUser,
  roleOptions,
} from '@/lib/data/admin';
import { donationData } from '@/lib/data/donation';
import type { FinanceEvent, Profile, Role } from '@/lib/data/home';
import { dateLabel, money, roles, today } from '@/lib/finance';
import { welcomeMessage } from '@/lib/welcome';
import { ActionForm, note } from '../donation/actions';
import { Drawer } from '../donation/drawer';
import { ModuleNav, type NavItem } from '../module-nav';
import { AuditHistory } from '../reports/reports';
import { Dropdown } from '../select';

type Tab = 'events' | 'users' | 'contacts' | 'starting' | 'settings' | 'history';
const tabs: (NavItem & { id: Tab })[] = [
  { id: 'events', label: 'Years & events', Icon: Calendar },
  { id: 'users', label: 'People & access', Icon: UserRound },
  { id: 'contacts', label: 'Contacts', Icon: CircleUserRound },
  { id: 'starting', label: 'Starting balances', Icon: Wallet },
  { id: 'settings', label: 'Settings', Icon: Settings },
  { id: 'history', label: 'Audit history', Icon: History },
];
const statusLabel = (s: FinanceEvent['status']) =>
  s === 'active' ? 'Active' : s === 'draft' ? 'Draft' : 'Closed';
type Open =
  | { type: 'event'; id: string }
  | { type: 'new-event' }
  | { type: 'user'; id: string }
  | { type: 'new-user' }
  | { type: 'contact'; id: string }
  | { type: 'new-contact' }
  | { type: 'start' };

const Section = ({ title, action }: { title: string; action?: React.ReactNode }) => (
  <div className="ad-section">
    <h3>{title}</h3>
    {action}
  </div>
);
const Add = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button type="button" className="primary ad-add" onClick={onClick}>
    <Plus /> {label}
  </button>
);
const Facts = ({ items }: { items: [string, string][] }) => (
  <dl className="dn-facts">
    {items.map(([l, v]) => (
      <div key={l}>
        <dt>{l}</dt>
        <dd>{v}</dd>
      </div>
    ))}
  </dl>
);
const Search_ = ({ value, set, label }: { value: string; set: (v: string) => void; label: string }) => (
  <label className="rp-search ad-search">
    <Search />
    <input
      type="search"
      aria-label={label}
      placeholder={label}
      value={value}
      onChange={(e) => set(e.target.value)}
    />
  </label>
);
const Select = ({
  label,
  name,
  options,
  value,
}: {
  label: string;
  name: string;
  options: [string, string][];
  value?: string;
}) => (
  <label>
    {label}
    <Dropdown name={name} required defaultValue={value ?? options[0]?.[0]}>
      {options.map(([v, t]) => (
        <option key={v} value={v}>
          {t}
        </option>
      ))}
    </Dropdown>
  </label>
);

export function AdminModule({
  me,
  uid,
  current,
  events,
  done,
}: {
  me: Profile;
  uid: string;
  current?: FinanceEvent;
  events: FinanceEvent[];
  done: (message: string) => void;
}) {
  const [tab, setTab] = useState<Tab>('events');
  const [panel, setPanel] = useState<Open>();
  const [query, setQuery] = useState('');
  const [newUser, setNewUser] = useState({ contact: '', name: '', email: '' });
  const [welcome, setWelcome] = useState<{ name: string; email: string; role: Role; sent: NewUser }>();
  const commands = adminCommands();
  const key = [uid, me.role];
  const users = useQuery({ queryKey: ['ad-users', ...key], queryFn: adminData.users });
  const contacts = useQuery({ queryKey: ['ad-contacts', ...key], queryFn: adminData.contacts });
  const starting = useQuery({ queryKey: ['ad-start', ...key], queryFn: adminData.starting });
  const settings = useQuery({
    queryKey: ['ad-settings', ...key],
    queryFn: adminData.settings,
    enabled: tab === 'settings',
  });
  const close = () => setPanel(undefined);
  const finish = (message: string) => {
    close();
    done(message);
  };
  const select = (next: string) => {
    setTab(next as Tab);
    setQuery('');
  };
  const people = users.data ?? [];
  const book = contacts.data ?? [];
  const activeEvent = events.find((e) => e.status === 'active');
  const treasurers = people.filter((u) => u.role === 'treasurer_admin' && u.is_active);
  const needle = query.trim().toLowerCase();
  const error = users.error ?? contacts.error ?? starting.error ?? settings.error;
  const years = [...new Set(events.map((e) => e.year_number))].sort((a, b) => b - a);

  const body = () => {
    if (tab === 'events')
      return (
        <>
          <Section
            title="Financial years & events"
            action={<Add label="Create event" onClick={() => setPanel({ type: 'new-event' })} />}
          />
          <p className="rp-note">
            Financial years run January to December. Only one event can be active at a time. A new year is
            created with its first event.
          </p>
          {years.length === 0 && <p className="empty">No events yet. Create the first event to begin.</p>}
          {years.map((y) => (
            <section key={y} className="ad-year">
              <h4>FY {y}</h4>
              <div className="fd-list">
                {events
                  .filter((e) => e.year_number === y)
                  .map((e) => (
                    <button
                      type="button"
                      key={e.event_id}
                      className="fd-row"
                      onClick={() => setPanel({ type: 'event', id: e.event_id })}
                    >
                      <span className="fd-icon">
                        <Calendar />
                      </span>
                      <span className="grow">
                        <b>{e.event_name}</b>
                        <small>{e.starts_on ? dateLabel(e.starts_on) : 'Start date not set'}</small>
                      </span>
                      <span
                        className={`fd-badge ${e.status === 'active' ? 'posted' : e.status === 'draft' ? 'pending' : ''}`}
                      >
                        {statusLabel(e.status)}
                      </span>
                      <ChevronRight />
                    </button>
                  ))}
              </div>
            </section>
          ))}
        </>
      );
    if (tab === 'users') {
      const list = people.filter(
        (u) => !needle || `${u.display_name} ${roles[u.role]}`.toLowerCase().includes(needle),
      );
      const count = (r: AdminUser['role']) => people.filter((u) => u.role === r && u.is_active).length;
      return (
        <>
          <Section
            title="People & access"
            action={
              <Add
                label="Add user"
                onClick={() => {
                  setNewUser({ contact: '', name: '', email: '' });
                  setPanel({ type: 'new-user' });
                }}
              />
            }
          />
          <div className="rp-tiles">
            <div>
              <span>Active Administrators</span>
              <strong>
                {count('treasurer_admin')} / {MAX_ADMINS}
              </strong>
            </div>
            <div>
              <span>Active Volunteers</span>
              <strong>{count('volunteer')}</strong>
            </div>
            <div>
              <span>Active Members / Auditors</span>
              <strong>{count('member_auditor')}</strong>
            </div>
          </div>
          <Search_ value={query} set={setQuery} label="Search people" />
          {list.length ? (
            <div className="fd-list">
              {list.map((u) => (
                <button
                  type="button"
                  key={u.user_id}
                  className="fd-row"
                  onClick={() => setPanel({ type: 'user', id: u.user_id })}
                >
                  <span className="fd-icon">
                    <UserRound />
                  </span>
                  <span className="grow">
                    <b>{u.display_name}</b>
                    <small>
                      {roles[u.role]}
                      {u.is_main_treasurer ? ' · Main Treasurer' : ''}
                    </small>
                  </span>
                  <span className={`fd-badge ${u.is_active ? 'posted' : 'rejected'}`}>
                    {u.is_active ? 'Active access' : 'Inactive'}
                  </span>
                  <ChevronRight />
                </button>
              ))}
            </div>
          ) : (
            <p className="empty">No users found.</p>
          )}
        </>
      );
    }
    if (tab === 'contacts') {
      const list = book.filter(
        (c) =>
          !needle || `${c.display_name} ${c.email ?? ''} ${c.contact_kind}`.toLowerCase().includes(needle),
      );
      return (
        <>
          <Section
            title="Contacts"
            action={<Add label="Add contact" onClick={() => setPanel({ type: 'new-contact' })} />}
          />
          <p className="rp-note">
            People and organisations can be donors, sponsors or vendors. A contact linked to an app user
            shares that identity.
          </p>
          <Search_ value={query} set={setQuery} label="Search contacts" />
          {list.length ? (
            <div className="fd-list">
              {list.map((c) => (
                <button
                  type="button"
                  key={c.contact_id}
                  className="fd-row"
                  onClick={() => setPanel({ type: 'contact', id: c.contact_id })}
                >
                  <span className="fd-icon">
                    <CircleUserRound />
                  </span>
                  <span className="grow">
                    <b>{c.display_name}</b>
                    <small>
                      {c.contact_kind === 'person' ? 'Person' : 'Organisation'}
                      {people.some((u) => u.contact_id === c.contact_id) ? ' · App user' : ''}
                    </small>
                  </span>
                  <span className={`fd-badge ${c.is_active ? 'posted' : 'rejected'}`}>
                    {c.is_active ? 'Active' : 'Inactive'}
                  </span>
                  <ChevronRight />
                </button>
              ))}
            </div>
          ) : (
            <p className="empty">No contacts found.</p>
          )}
        </>
      );
    }
    if (tab === 'starting') {
      const s = starting.data;
      return (
        <>
          <Section
            title="Starting balances"
            action={
              !s && !starting.isPending ? (
                <Add label="Enter starting balances" onClick={() => setPanel({ type: 'start' })} />
              ) : undefined
            }
          />
          {starting.isPending ? (
            <p className="empty" role="status">
              Loading…
            </p>
          ) : s ? (
            <>
              {note('Starting balances were recorded once for the committee and are locked.')}
              <div className="rp-tiles">
                <div>
                  <span>Opening bank</span>
                  <strong>{money(s.bank_paise)}</strong>
                </div>
                <div>
                  <span>Opening cash</span>
                  <strong>{money(s.cash_paise)}</strong>
                </div>
                <div>
                  <span>As of</span>
                  <strong>{dateLabel(s.effective_on)}</strong>
                </div>
              </div>
              <Facts
                items={[
                  ['Cash holder', s.cash_holder_name ?? '—'],
                  ['Total opening funds', money(s.bank_paise + s.cash_paise)],
                ]}
              />
            </>
          ) : (
            <p className="empty">
              Not set up. Enter the actual opening committee funds once before recording financial activity.
            </p>
          )}
        </>
      );
    }
    if (tab === 'settings') {
      const hour = Number(settings.data?.reminder_hour_utc ?? 3);
      return (
        <>
          <Section title="Committee settings" />
          <Facts items={fixedRules} />
          <p className="rp-note">These v1 rules are fixed by the database and cannot be changed here.</p>
          <Section title="Reminders" />
          {settings.isPending ? (
            <p className="empty" role="status">
              Loading…
            </p>
          ) : (
            <ActionForm
              key={hour}
              label="Save reminder time"
              success="Reminder time saved"
              done={finish}
              submit={(f) => commands.saveSetting('reminder_hour_utc', String(f.get('hour')))}
            >
              <label>
                Daily reminder for unresolved items
                <Dropdown name="hour" defaultValue={String(hour)}>
                  {Array.from({ length: 24 }, (_, h) => h).map((h) => (
                    <option key={h} value={h}>
                      {String(Math.floor((h * 60 + 330) / 60) % 24).padStart(2, '0')}:
                      {(h * 60 + 330) % 60 === 0 ? '00' : '30'} IST
                    </option>
                  ))}
                </Dropdown>
              </label>
              {note(
                'Reminders go to everyone who has unresolved work. Essential financial and access notifications always stay on.',
              )}
            </ActionForm>
          )}
        </>
      );
    }
    return (
      <>
        <Section title="Audit history" />
        <AuditHistory me={me} uid={uid} />
      </>
    );
  };

  const user = panel?.type === 'user' ? people.find((u) => u.user_id === panel.id) : undefined;
  const contact = panel?.type === 'contact' ? book.find((c) => c.contact_id === panel.id) : undefined;
  const event = panel?.type === 'event' ? events.find((e) => e.event_id === panel.id) : undefined;
  return (
    <div className="ad">
      <ModuleNav
        label="Administration"
        items={tabs}
        pinned={['events', 'users']}
        selected={tab}
        onSelect={select}
        noun="settings"
      />
      <section className="ad-content">{error ? <p role="alert">{error.message}</p> : body()}</section>
      {panel?.type === 'event' && event && (
        <EventPanel e={event} active={activeEvent} commands={commands} close={close} done={finish} />
      )}
      {panel?.type === 'new-event' && (
        <Drawer
          title="Create event"
          subtitle="Creates a draft. Nothing is recorded until it is activated."
          onClose={close}
        >
          <ActionForm
            label="Create draft event"
            success="Draft event created"
            done={finish}
            submit={(f) => commands.createEvent(f)}
          >
            <label>
              Event name
              <input name="name" required />
            </label>
            <div className="pair">
              <label>
                Financial year
                <input
                  name="year"
                  type="number"
                  min="2000"
                  max="2999"
                  defaultValue={current?.year_number ?? today().slice(0, 4)}
                  required
                />
              </label>
              <label>
                Start date (optional)
                <input name="starts" type="date" />
              </label>
            </div>
            <label>
              Copy categories from (optional)
              <Dropdown name="source" defaultValue="">
                <option value="">Start with blank categories</option>
                {events
                  .filter((e) => e.status !== 'draft')
                  .map((e) => (
                    <option key={e.event_id} value={e.event_id}>
                      {e.event_name} · FY {e.year_number}
                    </option>
                  ))}
              </Dropdown>
            </label>
            {note(
              'Copied categories keep their names with blank allocations. No payments, promises or claims are copied.',
            )}
          </ActionForm>
        </Drawer>
      )}
      {panel?.type === 'user' && user && (
        <UserPanel
          u={user}
          people={people}
          email={book.find((c) => c.contact_id === user.contact_id)?.email ?? ''}
          commands={commands}
          close={close}
          done={finish}
          onLink={(sent, email) => {
            close();
            setWelcome({ name: user.display_name, email, role: user.role, sent });
          }}
        />
      )}
      {panel?.type === 'new-user' && (
        <Drawer
          title="Add app user"
          subtitle="Sign-in access with one of the three fixed roles"
          onClose={close}
        >
          <ActionForm
            label="Add user"
            success="App user added"
            done={finish}
            submit={async (f) => {
              const sent = await commands.addUser(f);
              const picked = String(f.get('contact') ?? '');
              setWelcome({
                name:
                  book.find((c) => c.contact_id === picked)?.display_name ??
                  String(f.get('name') ?? '').trim(),
                email: String(f.get('email') ?? '').trim(),
                role: String(f.get('role')) as Role,
                sent,
              });
              return sent;
            }}
          >
            <label>
              Link an existing contact (optional)
              <Dropdown
                name="contact"
                value={newUser.contact}
                onChange={(e) => {
                  // An existing contact fills in the name and, when it has one, the e-mail.
                  const c = book.find((x) => x.contact_id === e.target.value);
                  setNewUser((n) => ({
                    contact: e.target.value,
                    name: c ? c.display_name : '',
                    email: c ? (c.email ?? '') : n.email,
                  }));
                }}
              >
                <option value="">Create a new contact</option>
                {book
                  .filter(
                    (c) =>
                      c.is_active &&
                      c.contact_kind === 'person' &&
                      !people.some((u) => u.contact_id === c.contact_id),
                  )
                  .map((c) => (
                    <option key={c.contact_id} value={c.contact_id}>
                      {c.display_name}
                    </option>
                  ))}
              </Dropdown>
            </label>
            <label>
              {newUser.contact ? 'Full name' : 'Full name (for a new contact)'}
              <input
                name="name"
                value={newUser.name}
                readOnly={!!newUser.contact}
                onChange={(e) => setNewUser((n) => ({ ...n, name: e.target.value }))}
              />
            </label>
            <label>
              Login e-mail
              <input
                name="email"
                type="email"
                required
                value={newUser.email}
                onChange={(e) => setNewUser((n) => ({ ...n, email: e.target.value }))}
              />
            </label>
            <Select label="Role" name="role" options={roleOptions} />
            {note(
              `You will get a one-time sign-in link and a welcome message to send them. At most ${MAX_ADMINS} Administrators can be active.`,
            )}
          </ActionForm>
        </Drawer>
      )}
      {welcome && <WelcomeDrawer who={welcome} from={me.display_name} close={() => setWelcome(undefined)} />}
      {(panel?.type === 'new-contact' || (panel?.type === 'contact' && contact)) && (
        <Drawer
          title={contact ? contact.display_name : 'Add contact'}
          subtitle={contact ? 'Edit contact' : 'A donor, sponsor or vendor'}
          onClose={close}
        >
          <ActionForm
            key={contact?.contact_id ?? 'new'}
            label="Save contact"
            success={contact ? 'Contact saved' : 'Contact added'}
            done={finish}
            submit={(f) => {
              if (!contact) return commands.createContact(f);
              if (
                f.get('active') === 'false' &&
                people.some((u) => u.is_active && u.contact_id === contact.contact_id)
              )
                throw new Error('Deactivate this person\u2019s app access first.');
              return commands.updateContact(contact.contact_id, f);
            }}
          >
            <label>
              Display name
              <input name="name" required defaultValue={contact?.display_name ?? ''} />
            </label>
            {!contact && (
              <Select
                label="Contact type"
                name="kind"
                options={[
                  ['person', 'Person'],
                  ['organisation', 'Organisation'],
                ]}
              />
            )}
            <label>
              Email (optional)
              <input name="email" type="email" defaultValue={contact?.email ?? ''} />
            </label>
            <label>
              Phone (optional)
              <input name="phone" type="tel" defaultValue={contact?.phone ?? ''} />
            </label>
            {contact && (
              <Select
                label="Status"
                name="active"
                options={[
                  ['true', 'Active'],
                  ['false', 'Inactive'],
                ]}
                value={String(contact.is_active)}
              />
            )}
            {contact &&
              note('Deactivating keeps every past payment, promise and expense that refers to this contact.')}
          </ActionForm>
        </Drawer>
      )}
      {panel?.type === 'start' && (
        <Drawer
          title="Enter starting balances"
          subtitle="Entered once for the whole committee"
          onClose={close}
        >
          <ActionForm
            label="Save starting balances"
            success="Starting balances saved"
            done={finish}
            submit={(f) => commands.enterStarting(f)}
          >
            {note('These are the actual opening bank and cash balances. They cannot be changed afterwards.')}
            <div className="pair">
              <label>
                Opening bank balance (₹)
                <input
                  name="bank"
                  inputMode="decimal"
                  required
                  defaultValue="0"
                  pattern="0|[0-9]+([.][0-9]{1,2})?"
                />
              </label>
              <label>
                Opening cash balance (₹)
                <input
                  name="cash"
                  inputMode="decimal"
                  required
                  defaultValue="0"
                  pattern="0|[0-9]+([.][0-9]{1,2})?"
                />
              </label>
            </div>
            <Select
              label="Treasurer holding the cash"
              name="holder"
              options={treasurers.map((u) => [u.user_id, u.display_name])}
            />
            <label>
              As of date
              <input name="date" type="date" required defaultValue={today()} max={today()} />
            </label>
            <label className="dn-check">
              <input type="checkbox" required /> I confirm these are the initial committee balances.
            </label>
          </ActionForm>
        </Drawer>
      )}
    </div>
  );
}

function EventPanel({
  e,
  active,
  commands,
  close,
  done,
}: {
  e: FinanceEvent;
  active?: FinanceEvent;
  commands: ReturnType<typeof adminCommands>;
  close: () => void;
  done: (m: string) => void;
}) {
  const [step, setStep] = useState<'view' | 'activate' | 'close'>('view');
  const promises = useQuery({
    queryKey: ['ad-open-promises', e.event_id],
    queryFn: async () => [
      ...(await donationData.promises(e.event_id, 'donation')),
      ...(await donationData.promises(e.event_id, 'sponsorship')),
    ],
    enabled: e.status === 'active',
  });
  const outstanding = (promises.data ?? []).reduce((n, p) => n + (p.cancelled_at ? 0 : p.open_paise), 0);
  const canActivate = e.status === 'draft' && !active;
  return (
    <Drawer
      title={step === 'activate' ? 'Activate event' : step === 'close' ? 'Close event' : e.event_name}
      subtitle={`FY ${e.year_number}`}
      onClose={close}
      back={step === 'view' ? undefined : () => setStep('view')}
      footer={
        step === 'view' && (e.status === 'active' || canActivate) ? (
          <button
            type="button"
            className="primary"
            onClick={() => setStep(e.status === 'active' ? 'close' : 'activate')}
          >
            {e.status === 'active' ? 'Close event' : 'Activate event'}
          </button>
        ) : undefined
      }
    >
      {step === 'view' && (
        <>
          <Facts
            items={[
              ['Event', e.event_name],
              ['Financial year', `FY ${e.year_number}`],
              ['Start date', e.starts_on ? dateLabel(e.starts_on) : '—'],
              ['Status', statusLabel(e.status)],
              ...(e.status === 'active'
                ? ([['Unfulfilled promises', promises.isPending ? '…' : money(outstanding)]] as [
                    string,
                    string,
                  ][])
                : []),
            ]}
          />
          {e.status === 'active' && (
            <div className="dn-info warn" role="note">
              <span>
                Close only after every pending payment, claim and cash transfer is resolved. Unfulfilled
                promises are cancelled and the remaining funds carry forward.
              </span>
            </div>
          )}
          {e.status === 'draft' &&
            active &&
            note(`${active.event_name} is active. Close it before activating this draft.`)}
          {e.status === 'closed' &&
            note('Closed events stay available for reading and reports. Nothing can be recorded in them.')}
        </>
      )}
      {step === 'activate' && (
        <ActionForm
          label="Activate event"
          success="Event activated"
          done={done}
          submit={() => commands.activateEvent(e.event_id)}
        >
          {note('The closing funds of the previous event carry forward as this event\u2019s opening funds.')}
          <label className="dn-check">
            <input type="checkbox" required /> I confirm this event can begin.
          </label>
        </ActionForm>
      )}
      {step === 'close' && (
        <ActionForm
          label="Close event"
          success="Event closed"
          done={done}
          submit={(f) => commands.closeEvent(e.event_id, f)}
        >
          <div className="dn-info warn" role="note">
            <span>Unfulfilled promises ({money(outstanding)}) will be cancelled. This cannot be undone.</span>
          </div>
          <label>
            Reason for closure
            <input name="reason" required />
          </label>
          <label className="dn-check">
            <input type="checkbox" required /> I confirm all pending payments, claims and transfers are
            resolved.
          </label>
        </ActionForm>
      )}
    </Drawer>
  );
}

function UserPanel({
  u,
  people,
  email,
  commands,
  close,
  done,
  onLink,
}: {
  u: AdminUser;
  people: AdminUser[];
  email: string;
  commands: ReturnType<typeof adminCommands>;
  close: () => void;
  done: (m: string) => void;
  onLink: (sent: NewUser, email: string) => void;
}) {
  const [step, setStep] = useState<'view' | 'edit' | 'main' | 'link'>('view');
  const choices = people.filter((p) => p.role === 'treasurer_admin' && p.is_active && !p.is_main_treasurer);
  return (
    <Drawer
      title={
        step === 'edit'
          ? 'Edit access'
          : step === 'main'
            ? 'Transfer Main Treasurer'
            : step === 'link'
              ? 'New sign-in link'
              : u.display_name
      }
      subtitle={roles[u.role]}
      onClose={close}
      back={step === 'view' ? undefined : () => setStep('view')}
      footer={
        step === 'view' ? (
          u.is_main_treasurer ? (
            <button
              type="button"
              className="primary"
              disabled={!choices.length}
              onClick={() => setStep('main')}
            >
              <ArrowLeftRight /> Transfer Main Treasurer
            </button>
          ) : (
            <button type="button" className="primary" onClick={() => setStep('edit')}>
              <Pencil /> Edit access
            </button>
          )
        ) : undefined
      }
    >
      {step === 'view' && (
        <>
          <Facts
            items={[
              ['Name', u.display_name],
              ['Role', roles[u.role]],
              ['Access', u.is_active ? 'Active' : 'Inactive'],
              ['Main Treasurer', u.is_main_treasurer ? 'Yes' : 'No'],
            ]}
          />
          {u.is_main_treasurer &&
            note(
              choices.length
                ? 'The Main Treasurer must stay active. Transfer the designation to another active Treasurer before changing this access.'
                : 'Add another active Treasurer first. The designation can only move to an active Treasurer.',
            )}
        </>
      )}
      {step === 'view' && !u.is_main_treasurer && (
        <button type="button" className="link" onClick={() => setStep('link')}>
          Lost or expired sign-in link? Create a new one
        </button>
      )}
      {step === 'link' && (
        <ActionForm
          label="Create sign-in link"
          success="Sign-in link created"
          done={() => undefined}
          submit={async (f) => {
            const sent = await commands.reissueLink(f);
            onLink(sent, String(f.get('email') ?? '').trim());
            return sent;
          }}
        >
          {note(
            'Only for someone who has not signed in yet. The new link replaces the old one and works once. If they have already signed in, they can use “Forgot password?” on the sign-in page.',
          )}
          <label>
            Login e-mail
            <input name="email" type="email" required defaultValue={email} />
          </label>
        </ActionForm>
      )}
      {step === 'edit' && (
        <ActionForm
          label="Save access"
          success="User access updated"
          done={done}
          submit={(f) => commands.updateAccess(u.user_id, f)}
        >
          <Select label="Role" name="role" options={roleOptions} value={u.role} />
          <Select
            label="Access"
            name="active"
            options={[
              ['true', 'Active'],
              ['false', 'Inactive'],
            ]}
            value={String(u.is_active)}
          />
          <label>
            Reason for the change
            <input name="reason" required />
          </label>
          {note(
            `Access changes are audited. At most ${MAX_ADMINS} Administrators can be active, and anyone holding committee cash must hand it over first.`,
          )}
        </ActionForm>
      )}
      {step === 'main' && (
        <ActionForm
          label="Transfer designation"
          success="Main Treasurer updated"
          done={done}
          submit={(f) => commands.transferMain(f)}
        >
          <Select
            label="New Main Treasurer"
            name="recipient"
            options={choices.map((c) => [c.user_id, c.display_name])}
          />
          <label>
            Reason
            <input name="reason" required />
          </label>
          <label className="dn-check">
            <input type="checkbox" required /> I confirm the transfer of the Main Treasurer designation.
          </label>
        </ActionForm>
      )}
    </Drawer>
  );
}

// Shown once after a user is added: the one-time link inside a ready-to-send welcome message.
function WelcomeDrawer({
  who,
  from,
  close,
}: {
  who: { name: string; email: string; role: Role; sent: NewUser };
  from: string;
  close: () => void;
}) {
  const [text, setText] = useState(() =>
    welcomeMessage({
      name: who.name,
      role: who.role,
      link: who.sent.link,
      validMinutes: who.sent.valid_minutes,
      from: `${from}, Treasurer`,
    }),
  );
  const [copied, setCopied] = useState<'message' | 'link'>();
  const copy = async (what: 'message' | 'link') => {
    await navigator.clipboard.writeText(what === 'link' ? who.sent.link : text);
    setCopied(what);
  };
  return (
    <Drawer title="User added" subtitle={who.email} onClose={close}>
      <div className="entry">
        {note(
          'Send this welcome message to the new user. The sign-in link inside works once and is shown only now: copy it before you close this window. If it is lost, create a new one from the user’s row.',
        )}
        <label>
          Welcome message
          <textarea
            rows={14}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setCopied(undefined);
            }}
          />
        </label>
        <button type="button" className="primary" onClick={() => copy('message')}>
          {copied === 'message' ? <Check /> : <Copy />}
          {copied === 'message' ? 'Message copied' : 'Copy welcome message'}
        </button>
        <button type="button" className="link" onClick={() => copy('link')}>
          {copied === 'link' ? 'Link copied' : 'Copy sign-in link only'}
        </button>
      </div>
    </Drawer>
  );
}
