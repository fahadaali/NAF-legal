import { useEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import { api, Conversation, Folder, User } from '../lib/api';
import { optionFor } from '../lib/consultations';
import { Icon, ICON_SM } from '../lib/icons';
import { formatDayHeading, formatNumber, formatTime } from '../lib/format';
import { streamingConversationIds, subscribeChatActivity } from '../lib/chatStream';
import { SectionPanel, type PanelItem } from '../naf/ui/section-panel';
import { Button } from '../naf/ui/button';
import { PanelRecord, PanelRecordList } from '../naf/ui/panel-records';
import { useConfirm, usePrompt } from './ConfirmDialog';

interface Props {
  user: User;
  activeConv: string | null;
  view: 'chat' | 'admin' | 'members' | 'tools' | 'deadlines' | 'case' | 'support' | 'search' | 'ai-tools';
  refreshKey: number;
  onSelectConv: (id: string) => void;
  onNewChat: () => void;
  onOpenAdmin: () => void;
  onOpenMembers: () => void;
  onOpenTools: () => void;
  onOpenDeadlines: () => void;
  /** يفتح شاشة البحث في المنصة بنصّ الاستعلام كما كُتب. */
  onOpenSearch: (q: string) => void;
  onOpenCase: () => void;
  onOpenSupport: () => void;
  /** يفتح لوحة الإدارة على تبويب «الإعدادات». */
  onOpenSettings: () => void;
  /** «الإعدادات» هي الحالية — لوحة الإدارة مفتوحةٌ على تبويبها. */
  settingsActive: boolean;
}

/** يؤجّل فعلاً إلى ما بعد إغلاق قائمة «المزيد» — انظر موضع استدعائه. */
function afterMenu(run: () => void): void {
  setTimeout(run, 0);
}

/** أيقونة نوع الاستشارة لصفّ السجلّ — مكوّن Lucide نفسه لا عنصرٌ مرسوم. */
function consultationGlyph(type: string | null | undefined): LucideIcon {
  const key = optionFor(type)?.iconKey;
  return key ? Icon[key] : Icon.consultation;
}

/**
 * المحادثات بأيامها لـ PanelRecordList.
 *
 * القائمة مرتَّبة بـ`updated_at` تنازلياً، فتبدّلُ العنوان بين صفٍّ وسابقه هو
 * حدُّ اليوم. والمحادثة بلا وقت — صفٌّ اصطناعيّ من نتيجة بحث — تبقى في
 * مجموعة ما قبلها، أو في مجموعةٍ بلا عنوانٍ إن بدأت القائمة بها.
 */
function dayGroups(convs: Conversation[]): { heading: string; items: Conversation[] }[] {
  const groups: { heading: string; items: Conversation[] }[] = [];
  for (const c of convs) {
    const heading = c.updated_at ? formatDayHeading(c.updated_at) : groups[groups.length - 1]?.heading ?? '';
    const last = groups[groups.length - 1];
    if (last && last.heading === heading) last.items.push(c);
    else groups.push({ heading, items: [c] });
  }
  return groups;
}

/* أقسام العمل — أربعة، فتُسرد بلا عنوان مجموعة (naf-terms.md: «ومنصةٌ أقسامُ
   عملها أربعةٌ أو أقل تسردها بلا عنوان»). والأيقونات من naf-icons.md. */
type SectionOpen = 'onOpenTools' | 'onOpenDeadlines' | 'onOpenCase' | 'onOpenSupport' | 'onOpenAdmin' | 'onOpenMembers' | 'onOpenSettings';
const SECTIONS: [Props['view'], string, keyof typeof Icon, SectionOpen][] = [
  ['tools', 'الأدوات القانونية', 'tools', 'onOpenTools'],
  ['deadlines', 'المواعيد النظامية', 'appointment', 'onOpenDeadlines'],
  ['case', 'ملف القضية', 'matter', 'onOpenCase'],
  ['support', 'الدعم', 'support', 'onOpenSupport'],
];
/* «النظام» — ما يضبطه المسؤول في المنصة. و«المستخدمون والصلاحيات» بأيقونة
   الفريق (Users) لا الصلاحية، و«الإعدادات» آخرها: تبويب «الإعدادات» في لوحة
   الإدارة، ورابطه الثاني في الشريط (naf-terms.md، naf-ui v2.13.0). */
const ADMIN_SECTIONS: [Props['view'] | 'settings', string, keyof typeof Icon, SectionOpen][] = [
  ['admin', 'لوحة الإدارة', 'adminPanel', 'onOpenAdmin'],
  ['members', 'المستخدمون والصلاحيات', 'members', 'onOpenMembers'],
  ['settings', 'الإعدادات', 'settings', 'onOpenSettings'],
];

export default function Sidebar(props: Props) {
  const [confirmAction, confirmDialog] = useConfirm();
  const [askValue, valueDialog] = usePrompt();
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [activeFolder, setActiveFolder] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  /** لا نتيجة لبحثٍ جرى — تفرّقها الشاشة الفارغة عن قائمةٍ لم تبدأ بعد. */
  const [noMatches, setNoMatches] = useState(false);

  /* المحادثات التي يجري فيها دورٌ الآن.
     `streamingConversationIds` كُتبت لهذا الموضع بنصّ توثيقها — «للشريط
     الجانبي» — ولم تُستورَد قطّ. فمن بدّل المحادثة أثناء توليدٍ يجري لم يجد
     في الشريط ما يدلّه على أين تركه، والتوليد يمضي في الخلفية على أي حال.
     والاشتراك على دورة الحياة وحدها — البدء والختام — لا على كل مقطعٍ من
     النصّ: الشريط لا يُعاد بناؤه مئة مرّة في الدور الواحد. */
  const [busyConvs, setBusyConvs] = useState<string[]>(() => streamingConversationIds());
  useEffect(() => subscribeChatActivity(() => setBusyConvs(streamingConversationIds())), []);

  /** رمزُ آخر طلبٍ للقائمة — ردٌّ سبقه طلبٌ أحدث لا يُكتب فوقه (قضيةٌ بُدّلت، بحثٌ مُسح). */
  const listToken = useRef(0);
  const load = () => {
    setNoMatches(false);
    const token = ++listToken.current;
    api
      .listConversations(undefined, activeFolder ?? undefined)
      .then((r) => token === listToken.current && setConvs(r.conversations))
      .catch(() => {});
  };
  const loadFolders = () => api.folders().then((r) => setFolders(r.folders)).catch(() => {});

  /* القضايا لا تتبع القضيةَ المختارة — اختيارُ قضيةٍ لا يغيّر قائمتها. والقائمة
     نفسها يجلبها أثرُ البحث أدناه وحده: كان هذا الأثر يجلبها أيضاً، فتُطلب مرّتين
     عند الفتح وعند كل تبديلٍ للقضية. */
  useEffect(() => {
    loadFolders();
  }, [props.refreshKey]);

  /* المنصة مفتوحةٌ في أكثر من نافذة: محادثةٌ بدأت أو حُذفت أو أُعيدت
     تسميتها في واحدةٍ لا تعلم بها الأخرى. فتُجلب القائمة عند العودة إلى
     النافذة — إلا والبحث قائم: نتائجه لا تُستبدل بالقائمة كاملة. */
  useEffect(() => {
    const onFocus = () => {
      if (!search) load();
      loadFolders();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [search, activeFolder]);

  const createFolder = async () => {
    const name = await askValue({ title: 'قضية جديدة', label: 'اسم القضية الجديدة', action: 'إنشاء' });
    if (!name?.trim()) return;
    await api.createFolder(name.trim());
    loadFolders();
  };

  const removeFolder = async (id: string) => {
    if (!(await confirmAction({ title: 'حذف القضية', description: 'لن تُحذف محادثاتها', action: 'حذف' }))) return;
    await api.deleteFolder(id);
    if (activeFolder === id) setActiveFolder(null);
    loadFolders();
  };

  /* البحث يتبع القضية المختارة كما تتبعها القائمة.
     كان الأثر معلَّقاً على `search` وحدها ولا يمرّر المجلّد، فمن رشّح قضيةً
     ثم كتب كلمةً رأى محادثاتٍ من قضايا أخرى — وشارةُ القضية ما زالت مضاءةً
     تقول إنها مُرشَّحة. والترشيح في الخادم لا هنا: الترشيح بعد القصّ يعطي
     صفحةً ناقصة أو فارغة. */
  useEffect(() => {
    if (!search) { load(); return; }
    const token = ++listToken.current;
    const t = setTimeout(() => {
      // ترشيح المحادثات في الشريط: بحثٌ لفظيّ في المحادثات وحدها.
      api.search(search, 'chats', activeFolder ?? undefined).then((r) => {
        if (token !== listToken.current) return;
        const seen = new Set<string>();
        const found = r.chats
          .filter((x) => (seen.has(x.conversation_id) ? false : seen.add(x.conversation_id)))
          .map((x) => ({
            id: x.conversation_id,
            title: x.title ?? '',
            consultation_type: null,
            origin: x.origin ?? null,
            origin_client: x.origin_client ?? null,
            created_at: 0,
            updated_at: 0,
          }));
        setConvs(found);
        setNoMatches(found.length === 0);
      }).catch(() => {});
    }, 350);
    return () => clearTimeout(t);
  }, [search, activeFolder, props.refreshKey]);

  const del = async (id: string) => {
    if (!(await confirmAction({ title: 'حذف هذه المحادثة', action: 'حذف' }))) return;
    await api.deleteConversation(id);
    load();
    if (props.activeConv === id) props.onNewChat();
  };

  const rename = async (c: Conversation) => {
    const title = await askValue({ title: 'إعادة تسمية', label: 'اسم المحادثة', defaultValue: c.title || '', action: 'حفظ' });
    if (title == null || title.trim() === '' || title === c.title) return;
    await api.renameConversation(c.id, title.trim()).catch(() => {});
    load();
  };

  /* الأقسام عناصرُ لا شجرة: اللوحة من السجلّ ترتّبها وترسمها روابطَ تنقّل
     بـ navLinkClassName، وتعلّم الحاليّ بـ aria-current، وتغلق الورقة على
     الجوال عند الاختيار. والوجهة حالةٌ في المنصة لا مسار، فهي onSelect. */
  /* «الإعدادات» تبويبٌ في لوحة الإدارة: فالحاليّ بينهما بحسب التبويب، لا
     يُعلَّم الاثنان معاً. */
  const isActive = (key: string) =>
    key === 'settings'
      ? props.view === 'admin' && props.settingsActive
      : key === 'admin'
        ? props.view === 'admin' && !props.settingsActive
        : props.view === key;
  const toItem = ([key, label, glyph, open]: (typeof ADMIN_SECTIONS)[number]): PanelItem => ({
    key,
    label,
    icon: Icon[glyph],
    onSelect: props[open],
    active: isActive(key),
  });

  const activeFolderRow = folders.find((f) => f.id === activeFolder);

  return (
    <>
      {confirmDialog}
      {valueDialog}
      {/* اللوحة مركّبةً من السجلّ (naf-terms.md «محتوى لوحة الأقسام وترتيبه»):
          الرأس بلا شعار — الشعار في الشريط — ثم الإجراء والبحث، ثم التنقّل،
          ثم قائمة المحادثات. والترتيب والمقاسات للمكوّن لا للمنصة. */}
      <SectionPanel
        title="مستشار ناف"
        subtitle="الاستشارات القانونية الذكية"
        /* «مستخدم (اطّلاع)» يقرأ ولا ينشئ. والزرّ يُخفى ولا يُعطَّل: زرٌّ
           معطَّل بلا سبب ظاهر يُقرأ عطلاً في المنصة، والخادم يردّ الإنشاء
           بـ٤٠٣ على أي حال. */
        primaryAction={
          props.user.role !== 'viewer'
            ? { label: 'محادثة جديدة', icon: Icon.add, onClick: props.onNewChat }
            : undefined
        }
        /* الحقل يرشّح المحادثات، و«Enter» أو الزرّ تحته يفتح البحث في المنصة
           كلها: محادثاتٍ ومخرجاتٍ وقاعدةَ معرفة. وكلاهما لفظيّ بلا نموذج. */
        search={{
          value: search,
          onValueChange: setSearch,
          placeholder: 'البحث في المحادثات',
          onSubmit: props.onOpenSearch,
          submitLabel: 'البحث في المنصة',
        }}
        /* أقسام العمل أربعة، فتُسرد بلا عنوان. و«النظام» للمسؤول وحده،
           والمجموعة الفارغة يسقط عنوانها مع عناصرها. */
        sections={SECTIONS.map(toItem)}
        groups={props.user.role === 'admin' ? { system: ADMIN_SECTIONS.map(toItem) } : undefined}
        records={{
          label: 'المحادثات',
          children: (
            /* قائمة السجلّات من السجلّ (naf-ui v2.15.0): صفٌّ في سطرٍ واحد —
               أيقونة النوع والعنوان و«جارٍ التوليد» والوقت — وإعادة التسمية
               والحذف في «المزيد». والشرائح فوقها قضايا، و«قضية جديدة» بعدها.
               وحذف القضية المختارة زرٌّ بجوارها: لا موضع له في الشريحة نفسها،
               وهو الموضع الوحيد في المنصة الذي تُحذف منه قضية. */
            <PanelRecordList
              filters={[
                { key: 'all', label: 'الكل' },
                ...folders.map((f) => ({ key: f.id, label: f.name, count: formatNumber(f.count) })),
              ]}
              activeFilter={activeFolder ?? 'all'}
              onFilterChange={(key) => setActiveFolder(key === 'all' ? null : key)}
              filterAction={
                <>
                  {activeFolderRow && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => removeFolder(activeFolderRow.id)}
                      aria-label={`حذف القضية ${activeFolderRow.name}`}
                      title="حذف القضية"
                    >
                      <Icon.delete size={ICON_SM} aria-hidden />
                    </Button>
                  )}
                  <Button variant="outline" size="sm" onClick={createFolder}>
                    <Icon.add size={ICON_SM} aria-hidden /> قضية جديدة
                  </Button>
                </>
              }
              groups={dayGroups(convs).map(({ heading, items }) => ({
                heading,
                items: items.map((c) => (
                  <PanelRecord
                    key={c.id}
                    icon={consultationGlyph(c.consultation_type)}
                    title={c.title || 'محادثة'}
                    meta={c.updated_at > 0 ? formatTime(c.updated_at) : undefined}
                    active={props.activeConv === c.id && props.view === 'chat'}
                    onSelect={() => props.onSelectConv(c.id)}
                    busyLabel={busyConvs.includes(c.id) ? 'جارٍ التوليد' : undefined}
                    /* النافذة تُفتح بعد أن تُغلق القائمة لا معها: قائمة Radix
                       تضع pointer-events: none على body ما دامت مفتوحة، والنافذة
                       التي تُفتح في أثناء إغلاقها تحفظ تلك القيمة وتعيدها عند
                       إغلاقها — فتبقى الصفحة كلّها لا تُنقر. مرفوعٌ إلى السجلّ. */
                    actions={[
                      { key: 'rename', label: 'إعادة تسمية', icon: Icon.edit, onSelect: () => afterMenu(() => rename(c)) },
                      { key: 'delete', label: 'حذف', icon: Icon.delete, destructive: true, onSelect: () => afterMenu(() => del(c.id)) },
                    ]}
                  />
                )),
              }))}
              /* بحثٌ لم يُطابق شيئاً ليس قائمةً لم تبدأ (§7): هذه تدعو إلى
                 توسيع البحث، وتلك إلى بدء الاستشارة الأولى. */
              empty={
                noMatches
                  ? activeFolder
                    ? 'لا محادثة تطابق بحثك في هذه القضية. جرّب كلمة أخرى، أو اختر «الكل».'
                    : 'لا محادثة تطابق بحثك. جرّب كلمة أخرى، أو ابحث في المنصة كلها.'
                  : 'لم تبدأ أي محادثة بعد. ابدأ بأول استشارة.'
              }
            />
          ),
        }}
      />
      {/* الهوية والمظهر والإشعارات وتسجيل الخروج في قائمة الحساب في الترويسة
          — الموضع نفسه في المنصات الخمس، ولا تدخل اللوحة. */}
    </>
  );
}
