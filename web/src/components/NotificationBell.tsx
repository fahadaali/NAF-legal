import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { formatDate, formatTime } from '../lib/format';
import { Icon, ICON_LG } from '../lib/icons';
import { Button } from '../naf/ui/button';
import { RailItem } from '../naf/ui/app-shell';

/* ══ الإشعارات: حالٌ واحدة وزرّان ══
   «موضع الإشعارات» في naf-terms.md (naf-ui v2.17.0): زرٌّ واحد في كل عرض —
   في الترويسة على الشاشة الواسعة (naf-only-desktop)، وفي الشريط السفلي على
   الجوال قبل «الإعدادات» (naf-only-mobile). فالحال هنا مرّةً واحدة، والزرّان
   يفتحان اللوحة نفسها تحت الترويسة. */
export type NotificationsState = ReturnType<typeof useNotifications>;

export function useNotifications() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<any[]>([]);
  const [unread, setUnread] = useState(0);
  /** الزرّ الذي فتح اللوحة — إليه يعود التركيز بعد Esc. */
  const opener = useRef<HTMLElement | null>(null);

  const load = () =>
    api.notifications().then((r) => {
      setItems(r.notifications);
      setUnread(r.unread);
    }).catch(() => {});

  useEffect(() => {
    load();
    // تحديث كل دقيقة — ولا نبضة والنافذة في الخلفية: لا أحد يقرأ الشارة.
    const t = setInterval(() => {
      if (!document.hidden) load();
    }, 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    /* نقرةٌ خارج اللوحة وخارج الزرّين تغلقها. والزرّان معلَّمان بـ
       data-notif-trigger: الزرّ في الشريط خارج حاضن اللوحة، فلو لم يُستثنَ
       لأغلق نقرُه اللوحةَ لحظة فتحها. */
    const onClick = (e: MouseEvent) => {
      const t = e.target as Element;
      if (open && !t.closest('.naf-header-panel') && !t.closest('[data-notif-trigger]')) setOpen(false);
    };
    // Esc يغلق اللوحة ويعيد التركيز إلى الزرّ الذي فتحها — كما تفعل قائمة الحساب في السجلّ.
    const onKey = (e: KeyboardEvent) => {
      if (!open || e.key !== 'Escape') return;
      setOpen(false);
      opener.current?.focus();
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = async (from: HTMLElement) => {
    opener.current = from;
    const next = !open;
    setOpen(next);
    if (next && unread > 0) {
      await api.markNotificationsRead().catch(() => {});
      setUnread(0);
      load();
    }
  };

  return { open, items, unread, toggle };
}

function UnreadBadge({ unread }: { unread: number }) {
  return unread > 0 ? <span className="notif-badge">{unread > 9 ? '9+' : unread}</span> : null;
}

/** الزرّ في الشريط السفلي على الجوال — قبل «الإعدادات». */
export function NotificationRailItem({ state }: { state: NotificationsState }) {
  return (
    <RailItem
      href="#"
      label="الإشعارات"
      className="naf-only-mobile"
      data-notif-trigger=""
      aria-haspopup="true"
      aria-expanded={state.open}
      icon={
        <>
          <Icon.notifications size={ICON_LG} aria-hidden />
          <UnreadBadge unread={state.unread} />
        </>
      }
      onClick={(e) => {
        e.preventDefault();
        state.toggle(e.currentTarget);
      }}
    />
  );
}

/** الزرّ في الترويسة على الشاشة الواسعة، واللوحة تحت الترويسة لكلا الزرّين. */
export default function NotificationBell({ state }: { state: NotificationsState }) {
  const { open, items, unread } = state;
  /* الحاضن بلا position عمداً: اللوحة `.naf-header-panel` تُثبَّت إلى
     الترويسة نفسها لا إلى الجرس — فتنسدل تحتها وتبقى داخل الشاشة على 375.
     كانت تنمو إلى الأعلى من الجرس بعرضٍ ثابت فتخرج عن الشاشة. */
  return (
    <div className="notif-wrap">
      <Button
        variant="ghost"
        size="icon-md"
        className="naf-only-desktop relative"
        data-notif-trigger=""
        onClick={(e) => state.toggle(e.currentTarget)}
        title="الإشعارات"
        aria-label="الإشعارات"
        aria-haspopup="true"
        aria-expanded={open}
      >
        <Icon.notifications aria-hidden />
        <UnreadBadge unread={unread} />
      </Button>
      {/* تبقى في الشجرة مطويّةً: الخروج حركةٌ تكتمل قبل أن تُخفى، والأنماط
          تتكفّل بذلك من `data-state` (naf-app-shell.css «طبقاتٌ عابرة»). */}
      <div className="naf-header-panel" data-state={open ? 'open' : 'closed'}>
        <div className="notif-head">الإشعارات</div>
        {items.length === 0 ? (
          <div className="empty-state" style={{ padding: 'var(--space-6)', fontSize: 'var(--text-sm)', lineHeight: 'var(--text-sm--line-height)' }}>لا إشعارات جديدة.</div>
        ) : (
          items.map((n) => (
            <div key={n.id} className={`notif-item ${n.read_at ? '' : 'unread'}`}>
              <div className="notif-title">{n.title}</div>
              {n.body && <div className="notif-body">{n.body}</div>}
              <div className="notif-time"><bdi>{formatDate(n.created_at)} {formatTime(n.created_at)}</bdi></div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
