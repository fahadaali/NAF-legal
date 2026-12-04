import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { formatDate, formatTime } from '../lib/format';
import { Icon, ICON_MD } from '../lib/icons';

// جرس الإشعارات داخل المنصّة
export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<any[]>([]);
  const [unread, setUnread] = useState(0);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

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
    const onClick = (e: MouseEvent) => {
      if (open && wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    // Esc يغلق اللوحة ويعيد التركيز إلى الجرس — وإلا ضاع التركيز في أوّل
    // الصفحة بعد الإغلاق بلوحة المفاتيح. كما تفعل قائمة الحساب في السجلّ.
    const onKey = (e: KeyboardEvent) => {
      if (!open || e.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && unread > 0) {
      await api.markNotificationsRead().catch(() => {});
      setUnread(0);
      load();
    }
  };

  /* الحاضن بلا position عمداً: اللوحة `.naf-header-panel` تُثبَّت إلى
     الترويسة نفسها لا إلى الجرس — فتنسدل تحتها وتبقى داخل الشاشة على 375.
     كانت تنمو إلى الأعلى من الجرس بعرضٍ ثابت فتخرج عن الشاشة. */
  return (
    <div className="notif-wrap" ref={wrap}>
      <button
        ref={trigger}
        type="button"
        className="theme-toggle"
        onClick={toggle}
        title="الإشعارات"
        aria-label="الإشعارات"
        aria-haspopup="true"
        aria-expanded={open}
      >
        <Icon.notifications size={ICON_MD} aria-hidden />{unread > 0 && <span className="notif-badge">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="naf-header-panel">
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
      )}
    </div>
  );
}
