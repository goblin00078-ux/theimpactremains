import { useState } from 'react';
import {
  Bug,
  Check,
  ChevronDown,
  Code2,
  Copy,
  FileText,
  Lightbulb,
  Mail,
  MessageCircle,
  Phone,
  Shield,
  Users,
} from 'lucide-react';
import {
  buildFeedbackMailtoUrl,
  buildFeedbackMessage,
  buildFeedbackWhatsappUrl,
  DEVELOPER_INFO,
  type FeedbackKind,
} from '../../lib/developerInfo';
import { LIBRARY_BRAND } from '../../data/library';

interface AdminAboutPanelProps {
  userEmail?: string;
  onToast: (message: string, kind?: 'success' | 'error' | 'info') => void;
}

const ROLE_CAPABILITIES = [
  {
    name: 'المالك الأساسي (Super Admin)',
    badgeClass: 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/30',
    features: [
      'صلاحية كاملة على جميع الكتب والتصنيفات والمؤلفين والإصدارات.',
      'إدارة الفريق الإداري والدعوات وتغيير الأدوار أو سحبها.',
      'الاطلاع على سجل العمليات الكامل والتحليلات وربط البريد.',
      'إدارة ملكية المنصة ونقلها رسمياً عند الحاجة.',
    ],
  },
  {
    name: 'مدير عام (Admin)',
    badgeClass: 'bg-emerald-500/12 text-emerald-700 border-emerald-500/30 dark:text-emerald-400',
    features: [
      'إنشاء الكتب وتعديلها ونشرها وأرشفتها وحذفها.',
      'إدارة التصنيفات والمؤلفين وتنبيهات الإصدارات والمشتركين.',
      'الاطلاع على سجل العمليات وإحصاءات القراءة والمشاهدات.',
      'إدارة الدعوات والأعضاء وفق حدود الصلاحية الممنوحة.',
    ],
  },
  {
    name: 'محرر محتوى (Editor)',
    badgeClass: 'bg-sky-500/12 text-sky-700 border-sky-500/30 dark:text-sky-400',
    features: [
      'إضافة الكتب وتحرير بياناتها ورفع الصفحات والفهارس والأغلفة.',
      'إدارة التصنيفات والمؤلفين وربطهم بالإصدارات.',
      'حفظ المسودات ومراجعتها (والنشر المباشر إذا مُنحت صلاحية النشر).',
    ],
  },
  {
    name: 'مُطّلع / مراجع (Viewer)',
    badgeClass: 'bg-zinc-500/12 text-[var(--ink-muted)] border-[var(--border-hairline)]',
    features: [
      'الاطلاع على نظرة عامة والكتب والتصنيفات والمؤلفين للقراءة فقط.',
      'لا يمكنه التعديل أو الحذف أو النشر أو إدارة المستخدمين.',
    ],
  },
  {
    name: 'القارئ (زائر أو حساب Google)',
    badgeClass: 'bg-amber-500/12 text-amber-800 border-amber-500/30 dark:text-amber-300',
    features: [
      'تصفح الرف والمكتبة وقراءة الكتب المتاحة مع حفظ آخر صفحة تلقائياً.',
      'إضافة الإشارات المرجعية والمفضلة والملاحظات الشخصية (متزامنة عند الدخول).',
      'حفظ الكتاب للقراءة دون إنترنت والاشتراك في تنبيهات الإصدارات القادمة.',
    ],
  },
];

const USAGE_POLICY_ITEMS = [
  {
    title: 'حماية المحتوى وحقوق النشر',
    body: `جميع الكتب والمواد المنشورة داخل «${LIBRARY_BRAND.title}» محفوظة الحقوق؛ يُسمح بالمطالعة الشخصية والمشاركة عبر الروابط الرسمية فقط، ويُمنع إعادة النشر أو الاستغلال التجاري دون إذن مسبق.`,
  },
  {
    title: 'الخصوصية وأمان القراء',
    body: 'تُحفظ بيانات القراءة الشخصية (آخر صفحة، الإشارات المرجعية، الملاحظات) لكل قارئ على حدة، ولا تُعرض قوائم حسابات القراء أو بياناتهم الشخصية داخل لوحة الإدارة؛ تظهر إحصاءات مجمّعة مجهولة الهوية فقط.',
  },
  {
    title: 'مسؤولية الصلاحيات الإدارية',
    body: 'الدخول إلى لوحة التحكم مقتصر على الحسابات المصرّح لها عبر التحقق السحابي، وتُسجّل جميع العمليات الإدارية في سجل العمليات للمراجعة والأمان. يُنصح بعدم مشاركة الحساب أو ترك الجلسة مفتوحة على أجهزة عامة.',
  },
  {
    title: 'تحديث البيانات والتخزين السحابي',
    body: 'تُحفظ بيانات الكتب والتصنيفات والمؤلفين والإعدادات فورياً في قاعدة البيانات السحابية، وتُرفع الملفات والأغلفة إلى التخزين المخصص لها مع التحقق من الصيغ والأحجام المسموح بها.',
  },
];

export function AdminAboutPanel({ userEmail = '', onToast }: AdminAboutPanelProps) {
  const [copiedKey, setCopiedKey] = useState<'phone' | 'email' | 'report' | null>(null);
  const [feedbackKind, setFeedbackKind] = useState<FeedbackKind>('issue');
  const [subject, setSubject] = useState('');
  const [sectionName, setSectionName] = useState('');
  const [details, setDetails] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [openSections, setOpenSections] = useState<{
    policy: boolean;
    feedback: boolean;
    roles: boolean;
  }>({
    policy: false,
    feedback: false,
    roles: false,
  });

  const toggleSection = (key: 'policy' | 'feedback' | 'roles') => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleCopy = async (key: 'phone' | 'email' | 'report', value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      onToast(`تم نسخ ${label}.`, 'success');
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2200);
    } catch {
      onToast('تعذر النسخ التلقائي. يمكنك النسخ يدوياً.', 'error');
    }
  };

  const buildValidatedMessage = (): string | null => {
    if (!subject.trim()) {
      setFormError('يرجى كتابة عنوان مختصر للمشكلة أو الاقتراح.');
      return null;
    }
    if (!details.trim() || details.trim().length < 8) {
      setFormError('يرجى كتابة تفاصيل كافية (8 أحرف على الأقل) لمساعدة المطور في المعالجة.');
      return null;
    }
    setFormError(null);
    return buildFeedbackMessage({
      kind: feedbackKind,
      subject,
      section: sectionName,
      details,
      senderEmail: userEmail,
    });
  };

  const handleSendWhatsapp = () => {
    const msg = buildValidatedMessage();
    if (!msg) return;
    const url = buildFeedbackWhatsappUrl(msg);
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.click();
    onToast('تم تجهيز الرسالة وفتح واتساب.', 'info');
  };

  const handleSendEmail = () => {
    const msg = buildValidatedMessage();
    if (!msg) return;
    const url = buildFeedbackMailtoUrl({ kind: feedbackKind, subject, message: msg });
    const link = document.createElement('a');
    link.href = url;
    link.click();
    onToast('تم تجهيز الرسالة وفتح تطبيق البريد.', 'info');
  };

  const handleCopyReport = async () => {
    const msg = buildValidatedMessage();
    if (!msg) return;
    await handleCopy('report', msg, 'ملخص البلاغ');
  };

  return (
    <div className="space-y-5">
      {/* Developer Card */}
      <section className="luxury-panel brass-hairline-top rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
              <Code2 className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[var(--ink)]">معلومات المطور والتواصل</h2>
              <p dir="ltr" className="mt-1 font-display text-lg font-bold text-[var(--accent)] text-right">
                {DEVELOPER_INFO.name}
              </p>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                {DEVELOPER_INFO.role} · للدعم التقني المباشر أو طلب تطويرات ومزايا جديدة.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:w-auto lg:min-w-[460px]">
            {/* Phone */}
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2.5">
              <a
                href={DEVELOPER_INFO.phoneHref}
                className="flex min-w-0 items-center gap-2 text-xs transition hover:text-[var(--accent)]"
              >
                <Phone className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                <div className="min-w-0">
                  <div className="text-[10px] text-[var(--ink-muted)]">جوال</div>
                  <div dir="ltr" className="font-mono-num font-semibold text-[var(--ink)]">
                    {DEVELOPER_INFO.phoneDisplay}
                  </div>
                </div>
              </a>
              <button
                type="button"
                onClick={() => void handleCopy('phone', DEVELOPER_INFO.phoneDisplay, 'رقم الجوال')}
                aria-label="نسخ رقم الجوال"
                className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
              >
                {copiedKey === 'phone' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>

            {/* WhatsApp */}
            <a
              href={DEVELOPER_INFO.whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs transition hover:border-emerald-500/60"
            >
              <MessageCircle className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
              <div className="min-w-0">
                <div className="text-[10px] text-emerald-800/80 dark:text-emerald-300/80">واتساب</div>
                <div dir="ltr" className="font-mono-num font-semibold text-emerald-800 dark:text-emerald-300">
                  {DEVELOPER_INFO.phoneDisplay}
                </div>
              </div>
            </a>

            {/* Email */}
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2.5">
              <a
                href={DEVELOPER_INFO.emailHref}
                className="flex min-w-0 items-center gap-2 text-xs transition hover:text-[var(--accent)]"
              >
                <Mail className="h-4 w-4 shrink-0 text-[var(--accent)]" />
                <div className="min-w-0">
                  <div className="text-[10px] text-[var(--ink-muted)]">إيميل</div>
                  <div dir="ltr" className="truncate font-mono text-[11px] font-semibold text-[var(--ink)]">
                    {DEVELOPER_INFO.email}
                  </div>
                </div>
              </a>
              <button
                type="button"
                onClick={() => void handleCopy('email', DEVELOPER_INFO.email, 'البريد الإلكتروني')}
                aria-label="نسخ البريد الإلكتروني"
                className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
              >
                {copiedKey === 'email' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
          </div>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Usage Policy */}
        <section className="luxury-panel rounded-2xl p-4 sm:p-5 lg:col-span-5">
          <button
            type="button"
            onClick={() => toggleSection('policy')}
            aria-expanded={openSections.policy}
            className="flex w-full items-center justify-between gap-2 text-right md:pointer-events-none"
          >
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 shrink-0 text-[var(--accent)]" />
              <h3 className="text-sm font-bold text-[var(--ink)]">سياسة الاستخدام</h3>
            </div>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-[var(--ink-muted)] transition-transform duration-200 md:hidden ${
                openSections.policy ? 'rotate-180 text-[var(--accent)]' : ''
              }`}
            />
          </button>

          <div
            className={`${
              openSections.policy ? 'mt-4 block' : 'hidden'
            } space-y-3 md:mt-4 md:block`}
          >
            {USAGE_POLICY_ITEMS.map((item) => (
              <div
                key={item.title}
                className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-3.5"
              >
                <h4 className="text-xs font-bold text-[var(--ink)]">{item.title}</h4>
                <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">{item.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Report Issue / Suggestions Form */}
        <section className="luxury-panel rounded-2xl p-4 sm:p-5 lg:col-span-7">
          <button
            type="button"
            onClick={() => toggleSection('feedback')}
            aria-expanded={openSections.feedback}
            className="flex w-full items-center justify-between gap-2 text-right md:pointer-events-none"
          >
            <div className="flex items-center gap-2">
              {feedbackKind === 'issue' ? (
                <Bug className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
              ) : (
                <Lightbulb className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              )}
              <h3 className="text-sm font-bold text-[var(--ink)]">الإبلاغ عن مشكلة واقتراحات</h3>
            </div>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-[var(--ink-muted)] transition-transform duration-200 md:hidden ${
                openSections.feedback ? 'rotate-180 text-[var(--accent)]' : ''
              }`}
            />
          </button>

          <div
            className={`${openSections.feedback ? 'mt-4 block' : 'hidden'} md:mt-4 md:block`}
          >
            <div className="mb-3 flex justify-start">
              <div className="inline-flex rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setFeedbackKind('issue')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition ${
                    feedbackKind === 'issue'
                      ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Bug className="h-3.5 w-3.5" />
                  إبلاغ عن مشكلة
                </button>
                <button
                  type="button"
                  onClick={() => setFeedbackKind('suggestion')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition ${
                    feedbackKind === 'suggestion'
                      ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <Lightbulb className="h-3.5 w-3.5" />
                  اقتراح تطوير
                </button>
              </div>
            </div>

            <p className="mb-4 text-xs leading-relaxed text-[var(--ink-muted)]">
              اكتب تفاصيل المشكلة أو الاقتراح وسيتم تجهيز الرسالة لإرسالها مباشرةً إلى المطور عبر واتساب أو البريد الإلكتروني أو نسخها كنص جاهز.
            </p>

            {formError && (
              <div
                role="alert"
                className="mb-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300"
              >
                {formError}
              </div>
            )}

            <div className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-[var(--ink-muted)]">
                    عنوان {feedbackKind === 'issue' ? 'المشكلة' : 'الاقتراح'} *
                  </label>
                  <input
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder={
                      feedbackKind === 'issue'
                        ? 'مثال: خطأ عند حفظ تصنيف جديد'
                        : 'مثال: إضافة تصدير للإحصائيات'
                    }
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-[var(--ink-muted)]">
                    القسم / الصفحة (اختياري)
                  </label>
                  <input
                    value={sectionName}
                    onChange={(e) => setSectionName(e.target.value)}
                    placeholder="مثال: التصنيفات، محرر الكتاب، الرئيسية..."
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-[var(--ink-muted)]">التفاصيل *</label>
                <textarea
                  rows={4}
                  value={details}
                  onChange={(e) => setDetails(e.target.value)}
                  placeholder={
                    feedbackKind === 'issue'
                      ? 'اشرح ما حدث والخطوات التي أدت إلى ظهور المشكلة أو نص رسالة الخطأ...'
                      : 'اشرح الفكرة أو التحسين المطلوب وكيف سيساعد القراء أو الفريق الإداري...'
                  }
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleSendWhatsapp}
                  className="admin-btn-primary"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  إرسال عبر واتساب
                </button>

                <button
                  type="button"
                  onClick={handleSendEmail}
                  className="admin-btn"
                >
                  <Mail className="h-3.5 w-3.5" />
                  إرسال بالبريد الإلكتروني
                </button>

                <button
                  type="button"
                  onClick={() => void handleCopyReport()}
                  className="admin-btn"
                >
                  {copiedKey === 'report' ? (
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  نسخ النص
                </button>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Roles & Features */}
      <section className="luxury-panel rounded-2xl p-4 sm:p-5">
        <button
          type="button"
          onClick={() => toggleSection('roles')}
          aria-expanded={openSections.roles}
          className="flex w-full items-center justify-between gap-2 text-right md:pointer-events-none"
        >
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 shrink-0 text-[var(--accent)]" />
            <h3 className="text-sm font-bold text-[var(--ink)]">مميزات المستخدمين والصلاحيات</h3>
          </div>
          <ChevronDown
            className={`h-4 w-4 shrink-0 text-[var(--ink-muted)] transition-transform duration-200 md:hidden ${
              openSections.roles ? 'rotate-180 text-[var(--accent)]' : ''
            }`}
          />
        </button>

        <div
          className={`${
            openSections.roles ? 'mt-4 grid' : 'hidden'
          } gap-3 md:mt-4 md:grid md:grid-cols-2 xl:grid-cols-3`}
        >
          {ROLE_CAPABILITIES.map((roleItem) => (
            <div
              key={roleItem.name}
              className="flex flex-col rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-4"
            >
              <div className="mb-2.5 flex items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold ${roleItem.badgeClass}`}
                >
                  <Shield className="h-3 w-3" />
                  {roleItem.name}
                </span>
              </div>
              <ul className="space-y-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                {roleItem.features.map((feat) => (
                  <li key={feat} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                    <span>{feat}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
