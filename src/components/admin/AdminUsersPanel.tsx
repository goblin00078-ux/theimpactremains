import { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  Copy,
  Edit3,
  KeyRound,
  Link2,
  Lock,
  Mail,
  MessageCircle,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  Shield,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  AdminInviteRecord,
  AdminRole,
  AdminRoleRecord,
  AuditLogRecord,
  OwnershipConfigRecord,
  OwnershipTransferRecord,
} from '../../types';
import {
  cancelOwnershipTransfer,
  canManageTargetRole,
  createAdminInvite,
  deleteAdminInvite,
  deleteAdminRole,
  finalizeOwnershipTransfer,
  getAssignableRoles,
  initiateOwnershipTransfer,
  isUserAuthRecent,
  MEMBER_STATUS_LABELS_AR,
  replaceAdminMember,
  revokeAdminInvite,
  ROLE_LABELS_AR,
  saveAdminRole,
  updateAdminMemberStatus,
  type AdminActor,
} from '../../lib/cmsService';
import { reauthenticateWithGoogle } from '../../lib/firebase';
import { sendAdminInviteEmail } from '../../lib/inviteEmailService';

type UsersSubTab = 'all' | 'admin' | 'editor' | 'viewer' | 'invites' | 'transfer';

interface AdminUsersPanelProps {
  user: User;
  actor: AdminActor;
  ownership: OwnershipConfigRecord | null;
  pendingTransfer: OwnershipTransferRecord | null;
  roles: AdminRoleRecord[];
  invites: AdminInviteRecord[];
  logs: AuditLogRecord[];
  onRefresh: () => Promise<void>;
  onOwnershipTransferred: () => Promise<void>;
  onToast: (message: string, kind?: 'success' | 'error' | 'info') => void;
}

export function AdminUsersPanel({
  user,
  actor,
  ownership,
  pendingTransfer,
  roles,
  invites,
  logs,
  onRefresh,
  onOwnershipTransferred,
  onToast,
}: AdminUsersPanelProps) {
  const [subTab, setSubTab] = useState<UsersSubTab>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Add user state
  const [addMode, setAddMode] = useState<'invite' | 'uid'>('invite');
  const [formEmail, setFormEmail] = useState('');
  const [formDisplayName, setFormDisplayName] = useState('');
  const [formUid, setFormUid] = useState('');
  const assignableRoles = useMemo(() => getAssignableRoles(actor.role), [actor.role]);
  const [formRole, setFormRole] = useState<Exclude<AdminRole, 'super_admin'>>(
    assignableRoles.includes('editor') ? 'editor' : 'viewer'
  );
  const [formCanPublish, setFormCanPublish] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sendingInviteId, setSendingInviteId] = useState<string | null>(null);
  const [lastCreatedInvite, setLastCreatedInvite] = useState<AdminInviteRecord | null>(null);

  const buildInviteShareUrl = (invite: AdminInviteRecord): string => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return `${origin}/admin?invite=${encodeURIComponent(invite.id)}`;
  };

  const buildInviteMessage = (invite: AdminInviteRecord): string => {
    const url = buildInviteShareUrl(invite);
    const roleAr = ROLE_LABELS_AR[invite.role];
    return `تمت دعوتك للانضمام إلى فريق إدارة «مكتبة الأثر» بصلاحية: ${roleAr}.\n\nافتح الرابط التالي وسجّل الدخول بحساب Google (${invite.email}) لقبول الدعوة:\n${url}`;
  };

  const buildMailtoHref = (invite: AdminInviteRecord): string => {
    const subject = encodeURIComponent('دعوة لإدارة منصة مكتبة الأثر');
    const body = encodeURIComponent(buildInviteMessage(invite));
    return `mailto:${encodeURIComponent(invite.email)}?subject=${subject}&body=${body}`;
  };

  const buildWhatsAppHref = (invite: AdminInviteRecord): string => {
    return `https://wa.me/?text=${encodeURIComponent(buildInviteMessage(invite))}`;
  };

  // Edit member modal
  const [editingMember, setEditingMember] = useState<AdminRoleRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<Exclude<AdminRole, 'super_admin'>>('editor');
  const [editCanPublish, setEditCanPublish] = useState(false);

  // Replace admin modal
  const [replacingMember, setReplacingMember] = useState<AdminRoleRecord | null>(null);
  const [replaceEmail, setReplaceEmail] = useState('');
  const [replaceName, setReplaceName] = useState('');
  const [replaceRole, setReplaceRole] = useState<Exclude<AdminRole, 'super_admin'>>('admin');
  const [replaceCanPublish, setReplaceCanPublish] = useState(false);

  // Ownership transfer state
  const [transferTargetEmail, setTransferTargetEmail] = useState('');
  const [transferConfirmText, setTransferConfirmText] = useState('');
  const [transferBusy, setTransferBusy] = useState(false);

  const isSoleOwner = actor.role === 'super_admin' && Boolean(actor.isSoleOwner);
  const ownerUid = ownership?.ownerUid || (isSoleOwner ? actor.uid : undefined);

  const lastActivityByUid = useMemo(() => {
    const map = new Map<string, number>();
    for (const log of logs) {
      if (!log.actorUid) continue;
      const existing = map.get(log.actorUid) ?? 0;
      if (log.createdAtMs > existing) {
        map.set(log.actorUid, log.createdAtMs);
      }
    }
    return map;
  }, [logs]);

  const counts = useMemo(() => {
    const admins = roles.filter((r) => r.role === 'admin').length;
    const editors = roles.filter((r) => r.role === 'editor').length;
    const viewers = roles.filter((r) => r.role === 'viewer').length;
    const suspended = roles.filter((r) => r.status === 'suspended').length;
    const pendingInvites = invites.filter((i) => i.status === 'pending' && i.expiresAtMs > Date.now()).length;
    return { admins, editors, viewers, suspended, pendingInvites };
  }, [roles, invites]);

  const displayedRoles = useMemo(() => {
    if (subTab === 'admin' || subTab === 'editor' || subTab === 'viewer') {
      return roles.filter((r) => r.role === subTab);
    }
    return roles;
  }, [roles, subTab]);

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(key);
      window.setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      onToast('تعذر النسخ تلقائياً.', 'error');
    }
  };

  const ensureRecentReauth = async (): Promise<boolean> => {
    const recent = await isUserAuthRecent(user, 540);
    if (recent) return true;
    try {
      onToast('يرجى إعادة تأكيد هويتك عبر نافذة Google...', 'info');
      await reauthenticateWithGoogle(user);
      return true;
    } catch {
      onToast('تم إلغاء إعادة التحقق أو تعذر إتمامه.', 'error');
      return false;
    }
  };

  const handleAddMember = async () => {
    setSubmitting(true);
    try {
      if (addMode === 'invite') {
        const created = await createAdminInvite(actor, {
          email: formEmail,
          displayName: formDisplayName,
          role: formRole,
          canPublish: formRole === 'admin' ? true : formCanPublish,
          expiresInDays: 7,
        });
        setLastCreatedInvite(created);
        setSubTab('invites');
        setFormEmail('');
        setFormDisplayName('');
        setFormCanPublish(false);
        await onRefresh();
        const emailRes = await sendAdminInviteEmail(created.id);
        onToast(
          emailRes.ok
            ? 'تم إنشاء الدعوة وإرسالها عبر البريد الإلكتروني تلقائياً.'
            : `تم إنشاء الدعوة. ${emailRes.message}`,
          emailRes.ok ? 'success' : 'info'
        );
      } else {
        const exists = roles.some((r) => r.uid === formUid.trim());
        await saveAdminRole(
          actor,
          {
            uid: formUid,
            email: formEmail,
            displayName: formDisplayName,
            role: formRole,
            status: 'active',
            canPublish: formRole === 'admin' ? true : formCanPublish,
          },
          exists,
          ownerUid
        );
        setFormUid('');
        setFormEmail('');
        setFormDisplayName('');
        setFormCanPublish(false);
        await onRefresh();
        onToast('تم حفظ الصلاحية وربطها بمعرّف الحساب (UID).', 'success');
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر تنفيذ العملية.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditMember = (member: AdminRoleRecord) => {
    setEditingMember(member);
    setEditName(member.displayName);
    setEditRole(member.role === 'super_admin' ? 'admin' : member.role);
    setEditCanPublish(member.canPublish);
  };

  const handleSaveEditMember = async () => {
    if (!editingMember) return;
    if (editingMember.role === 'admin' || editRole === 'admin') {
      const ok = await ensureRecentReauth();
      if (!ok) return;
    }
    setSubmitting(true);
    try {
      await saveAdminRole(
        actor,
        {
          uid: editingMember.uid,
          email: editingMember.email,
          displayName: editName,
          role: editRole,
          status: editingMember.status,
          canPublish: editRole === 'admin' ? true : editCanPublish,
        },
        true,
        ownerUid
      );
      setEditingMember(null);
      await onRefresh();
      onToast('تم تحديث صلاحيات المستخدم بنجاح.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر التحديث.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (member: AdminRoleRecord) => {
    const nextStatus = member.status === 'suspended' ? 'active' : 'suspended';
    if (member.role === 'admin') {
      const ok = await ensureRecentReauth();
      if (!ok) return;
    }
    try {
      await updateAdminMemberStatus(actor, member, nextStatus, ownerUid);
      await onRefresh();
      onToast(
        nextStatus === 'suspended'
          ? 'تم إيقاف الحساب الإداري وسُحبت صلاحياته فوراً.'
          : 'تمت إعادة تفعيل الحساب الإداري.',
        'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر تغيير حالة الحساب.', 'error');
    }
  };

  const handleRevokeMember = async (member: AdminRoleRecord) => {
    const confirmed = window.confirm(
      `هل تريد سحب صلاحية (${member.email}) وإزالته من فريق الإدارة؟ لن يتم حذف أي كتب أو بيانات قراء.`
    );
    if (!confirmed) return;
    if (member.role === 'admin') {
      const ok = await ensureRecentReauth();
      if (!ok) return;
    }
    try {
      await deleteAdminRole(actor, member.uid, member.email, member.role, ownerUid);
      await onRefresh();
      onToast('تم سحب الصلاحية وحذف ارتباط المستخدم بفريق الإدارة.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر سحب الصلاحية.', 'error');
    }
  };

  const handleReplaceSubmit = async () => {
    if (!replacingMember) return;
    const ok = await ensureRecentReauth();
    if (!ok) return;
    setSubmitting(true);
    try {
      await replaceAdminMember(
        actor,
        replacingMember,
        {
          email: replaceEmail,
          displayName: replaceName,
          role: replaceRole,
          canPublish: replaceRole === 'admin' ? true : replaceCanPublish,
        },
        ownerUid
      );
      setReplacingMember(null);
      setReplaceEmail('');
      setReplaceName('');
      await onRefresh();
      onToast(
        'تم إلغاء صلاحية الحساب السابق وإنشاء دعوة موثقة للحساب الجديد دون المساس بأي كتب أو بيانات قراء.',
        'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر تنفيذ الاستبدال.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartTransfer = async () => {
    if (!isSoleOwner) return;
    setTransferBusy(true);
    try {
      const ok = await ensureRecentReauth();
      if (!ok) return;
      await initiateOwnershipTransfer(actor, transferTargetEmail);
      setTransferTargetEmail('');
      await onRefresh();
      onToast(
        'تم إنشاء طلب نقل الملكية. يجب الآن أن يسجّل الحساب الجديد الدخول بحساب Google الموثّق ويوافق على الاستلام.',
        'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر بدء نقل الملكية.', 'error');
    } finally {
      setTransferBusy(false);
    }
  };

  const handleFinalizeTransfer = async () => {
    if (!isSoleOwner || !ownership || !pendingTransfer) return;
    if (transferConfirmText.trim() !== 'نقل الملكية') {
      onToast('اكتب عبارة «نقل الملكية» للتأكيد النهائي.', 'error');
      return;
    }
    setTransferBusy(true);
    try {
      await reauthenticateWithGoogle(user);
      await finalizeOwnershipTransfer(actor, ownership, pendingTransfer);
      setTransferConfirmText('');
      onToast('تم نقل الملكية الكاملة بنجاح وإلغاء صلاحية المالك السابق.', 'success');
      await onOwnershipTransferred();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر إتمام نقل الملكية.', 'error');
    } finally {
      setTransferBusy(false);
    }
  };

  const handleCancelTransfer = async () => {
    if (!isSoleOwner) return;
    setTransferBusy(true);
    try {
      const ok = await ensureRecentReauth();
      if (!ok) return;
      await cancelOwnershipTransfer(actor);
      await onRefresh();
      onToast('تم إلغاء طلب نقل الملكية.', 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر الإلغاء.', 'error');
    } finally {
      setTransferBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: 'المالك الأساسي', value: ownership ? 1 : 1 },
          { label: 'المديرون', value: counts.admins },
          { label: 'المحررون', value: counts.editors },
          { label: 'المشاهدون', value: counts.viewers },
          { label: 'دعوات معلقة', value: counts.pendingInvites },
          { label: 'حسابات موقوفة', value: counts.suspended },
        ].map((item) => (
          <div key={item.label} className="luxury-panel rounded-2xl p-4">
            <div className="text-[11px] text-[var(--ink-muted)]">{item.label}</div>
            <div className="mt-1 text-2xl font-bold text-[var(--ink)]">{item.value}</div>
          </div>
        ))}
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-hairline)] pb-2">
        {(
          [
            { id: 'all', label: `الكل (${roles.length})`, show: true },
            { id: 'admin', label: `المديرون (${counts.admins})`, show: true },
            { id: 'editor', label: `المحررون (${counts.editors})`, show: true },
            { id: 'viewer', label: `المشاهدون (${counts.viewers})`, show: true },
            { id: 'invites', label: `الدعوات (${invites.length})`, show: true },
            { id: 'transfer', label: 'نقل الملكية', show: isSoleOwner },
          ] as Array<{ id: UsersSubTab; label: string; show: boolean }>
        )
          .filter((t) => t.show)
          .map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                subTab === t.id
                  ? 'bg-[var(--accent)] text-white shadow-sm'
                  : 'text-[var(--ink-muted)] hover:bg-[var(--surface-elevated)] hover:text-[var(--ink)]'
              }`}
            >
              {t.label}
            </button>
          ))}
      </div>

      {subTab === 'transfer' && isSoleOwner ? (
        <div className="luxury-panel brass-hairline-top space-y-5 rounded-2xl p-6">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600">
              <ArrowLeftRight className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[var(--ink)]">نقل ملكية مكتبة الأثر بالكامل</h3>
              <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                إجراء أمني من ثلاث خطوات يتطلب إعادة التحقق من هويتك الحالية وموافقة الحساب الجديد بعد تسجيل دخوله الموثّق بـ Google. بعد النقل تُلغى صلاحيتك تلقائياً ويمكن للمالك الجديد دعوتك كمدير لاحقاً إن رغب.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs leading-relaxed text-[var(--ink)]">
            <div className="flex items-center gap-2 font-bold text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4" />
              ملاحظة بشأن تخزين الملفات (Supabase Storage)
            </div>
            <p className="mt-1.5 text-[var(--ink-muted)]">
              يعتمد رفع الملفات وحذفها وتوقيع روابطها على Supabase Storage عبر دالة <code dir="ltr">library-storage</code> التي تتحقق مباشرة في كل طلب من مستند الملكية <code dir="ltr">/systemConfig/ownership</code> داخل Firestore؛ لذلك تنتقل صلاحية المالك تلقائياً بعد إتمام النقل هنا دون الحاجة لتعديل أسرار التخزين أو Custom Claims.
            </p>
          </div>

          {ownership && (
            <div className="grid gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-4 text-xs sm:grid-cols-3">
              <div>
                <div className="text-[11px] text-[var(--ink-muted)]">المالك الحالي</div>
                <div className="mt-0.5 font-semibold text-[var(--ink)]" dir="ltr">
                  {ownership.ownerEmail}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--ink-muted)]">معرّف المالك (UID)</div>
                <div className="mt-0.5 truncate font-mono text-[11px] text-[var(--ink)]" dir="ltr">
                  {ownership.ownerUid}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--ink-muted)]">إصدار الملكية</div>
                <div className="mt-0.5 font-semibold text-[var(--ink)]">v{ownership.transferVersion}</div>
              </div>
            </div>
          )}

          {pendingTransfer &&
          (pendingTransfer.status === 'pending_recipient' ||
            pendingTransfer.status === 'accepted_by_recipient') ? (
            <div className="space-y-4 rounded-2xl border border-[var(--accent)]/40 bg-[var(--accent-soft)]/40 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-bold text-[var(--ink)]">
                  {pendingTransfer.status === 'pending_recipient'
                    ? 'الخطوة 2: بانتظار تسجيل دخول وموافقة المالك الجديد'
                    : 'الخطوة 3: المالك الجديد وافق — جاهز للتأكيد النهائي'}
                </div>
                <span className="rounded-lg bg-[var(--surface-solid)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)]">
                  ينتهي: {new Date(pendingTransfer.expiresAtMs).toLocaleString('ar-SA')}
                </span>
              </div>

              <div className="space-y-1 text-xs text-[var(--ink)]">
                <div>
                  البريد المستهدف:{' '}
                  <strong dir="ltr">{pendingTransfer.toEmail}</strong>
                </div>
                {pendingTransfer.toUid && (
                  <div>
                    معرّف الحساب الموثّق (UID):{' '}
                    <code dir="ltr" className="rounded bg-[var(--surface-solid)] px-1.5 py-0.5 font-mono text-[11px]">
                      {pendingTransfer.toUid}
                    </code>
                  </div>
                )}
              </div>

              {pendingTransfer.status === 'accepted_by_recipient' && (
                <div className="space-y-3 border-t border-[var(--border-hairline)] pt-4">
                  <p className="text-xs leading-relaxed text-red-700 dark:text-red-300">
                    تحذير نهائي: عند الضغط على «تأكيد النقل النهائي» ستنتقل السيطرة الكاملة إلى{' '}
                    <strong dir="ltr">{pendingTransfer.toEmail}</strong> وستُزال صلاحيتك الإدارية فوراً. لن تُحذف أي كتب أو بيانات قراء.
                  </p>
                  <input
                    value={transferConfirmText}
                    onChange={(e) => setTransferConfirmText(e.target.value)}
                    placeholder="اكتب عبارة: نقل الملكية"
                    className="w-full max-w-xs rounded-xl border border-red-500/40 bg-[var(--surface-solid)] px-3.5 py-2 text-xs text-[var(--ink)]"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={transferBusy || transferConfirmText.trim() !== 'نقل الملكية'}
                      onClick={() => void handleFinalizeTransfer()}
                      className="rounded-xl bg-red-700 px-5 py-2.5 text-xs font-bold text-white transition hover:bg-red-800 disabled:opacity-50"
                    >
                      {transferBusy ? 'جارٍ التنفيذ...' : 'إعادة التحقق وتأكيد النقل النهائي'}
                    </button>
                    <button
                      type="button"
                      disabled={transferBusy}
                      onClick={() => void handleCancelTransfer()}
                      className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-4 py-2.5 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
                    >
                      إلغاء الطلب
                    </button>
                  </div>
                </div>
              )}

              {pendingTransfer.status === 'pending_recipient' && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={transferBusy}
                    onClick={() => void onRefresh()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-3.5 py-2 text-xs font-medium text-[var(--ink)]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    تحديث الحالة
                  </button>
                  <button
                    type="button"
                    disabled={transferBusy}
                    onClick={() => void handleCancelTransfer()}
                    className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs font-medium text-red-700 dark:text-red-300"
                  >
                    إلغاء الطلب
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-5">
              <h4 className="text-sm font-bold text-[var(--ink)]">الخطوة 1: بدء طلب نقل الملكية</h4>
              <p className="text-xs text-[var(--ink-muted)]">
                أدخل البريد الإلكتروني لحساب Google الذي سيستلم ملكية المكتبة. صالح لمدة 24 ساعة فقط.
              </p>
              <div className="flex flex-wrap gap-2.5">
                <input
                  dir="ltr"
                  type="email"
                  value={transferTargetEmail}
                  onChange={(e) => setTransferTargetEmail(e.target.value)}
                  placeholder="new-owner@gmail.com"
                  className="min-w-[240px] flex-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-3.5 py-2.5 text-xs text-[var(--ink)]"
                />
                <button
                  type="button"
                  disabled={transferBusy || !transferTargetEmail.trim()}
                  onClick={() => void handleStartTransfer()}
                  className="btn-brass inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-semibold disabled:opacity-50"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {transferBusy ? 'جارٍ الإعداد...' : 'إعادة التحقق وبدء الطلب'}
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-3">
          {/* Add User / Invite Form */}
          <div className="luxury-panel space-y-3.5 rounded-2xl p-5">
            <div className="flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-[var(--accent)]" />
              <h3 className="text-sm font-bold text-[var(--ink)]">إضافة عضو لفريق الإدارة</h3>
            </div>

            <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-1 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setAddMode('invite')}
                className={`rounded-lg py-1.5 transition ${
                  addMode === 'invite' ? 'bg-[var(--accent)] text-white' : 'text-[var(--ink-muted)]'
                }`}
              >
                دعوة موثّقة (آمن)
              </button>
              <button
                type="button"
                onClick={() => setAddMode('uid')}
                className={`rounded-lg py-1.5 transition ${
                  addMode === 'uid' ? 'bg-[var(--accent)] text-white' : 'text-[var(--ink-muted)]'
                }`}
              >
                ربط بـ UID مباشر
              </button>
            </div>

            <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
              {addMode === 'invite'
                ? 'لا تُمنح أي صلاحية بمجرد إدخال البريد؛ يجب على المستخدم فتح رابط الدعوة وتسجيل الدخول بحساب Google الموثّق ثم قبولها ليُربط دوره بـ UID الحقيقي.'
                : 'استخدم هذا الخيار فقط إذا كنت قد نسخت UID الموثّق للمستخدم من Firebase Authentication.'}
            </p>
            {addMode === 'invite' && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-800 dark:text-amber-200">
                <strong>ملاحظة مهمة:</strong> لا يوجد مزوّد بريد إلكتروني تلقائي (SMTP / Resend) مربوط حالياً، لذا لا تصل الدعوة تلقائياً إلى صندوق بريد المدعو. بعد الإنشاء يمكنك نسخ الرابط وإرساله فوراً عبر البريد أو واتساب.
              </div>
            )}

            {addMode === 'uid' && (
              <input
                dir="ltr"
                value={formUid}
                onChange={(e) => setFormUid(e.target.value)}
                placeholder="Firebase Auth UID"
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)]"
              />
            )}

            <input
              dir="ltr"
              type="email"
              value={formEmail}
              onChange={(e) => setFormEmail(e.target.value)}
              placeholder="member@gmail.com"
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)]"
            />
            <input
              value={formDisplayName}
              onChange={(e) => setFormDisplayName(e.target.value)}
              placeholder="الاسم الظاهر"
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)]"
            />
            <select
              value={formRole}
              onChange={(e) => setFormRole(e.target.value as Exclude<AdminRole, 'super_admin'>)}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)]"
            >
              {assignableRoles.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS_AR[r]}
                </option>
              ))}
            </select>

            {formRole === 'editor' && (
              <label className="flex items-center gap-2 text-xs text-[var(--ink)]">
                <input
                  type="checkbox"
                  checked={formCanPublish}
                  onChange={(e) => setFormCanPublish(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                منح صلاحية نشر الكتب وإلغاء نشرها
              </label>
            )}

            <button
              type="button"
              disabled={submitting || !formEmail.trim() || (addMode === 'uid' && !formUid.trim())}
              onClick={() => void handleAddMember()}
              className="btn-brass w-full rounded-xl py-2.5 text-xs font-semibold disabled:opacity-50"
            >
              {submitting
                ? 'جارٍ التنفيذ...'
                : addMode === 'invite'
                ? 'إنشاء دعوة موثقة'
                : 'حفظ وربط الصلاحية'}
            </button>
          </div>

          {/* Right Panel: Members or Invites */}
          <div className="luxury-panel space-y-3 rounded-2xl p-5 lg:col-span-2">
            {subTab === 'invites' ? (
              <>
                <h3 className="text-sm font-bold text-[var(--ink)]">
                  الدعوات المرسلة ({invites.length})
                </h3>
                {lastCreatedInvite && (
                  <div className="space-y-2 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)]/35 p-3.5 text-xs">
                    <div className="font-bold text-[var(--ink)]">
                      تم تجهيز دعوة <span dir="ltr">{lastCreatedInvite.email}</span> — أرسل الرابط الآن:
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void copyText(`invite-banner-${lastCreatedInvite.id}`, buildInviteShareUrl(lastCreatedInvite))}
                        className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[11px] font-semibold text-white"
                      >
                        {copiedId === `invite-banner-${lastCreatedInvite.id}` ? <Check className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
                        {copiedId === `invite-banner-${lastCreatedInvite.id}` ? 'تم نسخ الرابط' : 'نسخ رابط الدعوة'}
                      </button>
                      <a
                        href={buildMailtoHref(lastCreatedInvite)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-3 py-1.5 text-[11px] font-semibold text-[var(--ink)] hover:border-[var(--accent)]"
                      >
                        <Mail className="h-3.5 w-3.5" />
                        فتح البريد وإرسال
                      </a>
                      <a
                        href={buildWhatsAppHref(lastCreatedInvite)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-600/35 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        واتساب
                      </a>
                    </div>
                  </div>
                )}
                {invites.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[var(--ink-muted)]">
                    لا توجد دعوات حالياً.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {invites.map((inv) => {
                      const expired = inv.status === 'pending' && inv.expiresAtMs <= Date.now();
                      const canAct = canManageTargetRole(actor.role, inv.role);
                      return (
                        <div
                          key={inv.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-3.5 text-xs"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Mail className="h-3.5 w-3.5 text-[var(--accent)]" />
                              <span className="font-semibold text-[var(--ink)]" dir="ltr">
                                {inv.email}
                              </span>
                              <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                                {ROLE_LABELS_AR[inv.role]}
                              </span>
                              <span
                                className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                                  inv.status === 'accepted'
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : inv.status === 'revoked' || expired
                                    ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                    : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                }`}
                              >
                                {inv.status === 'accepted'
                                  ? 'مقبولة ومربوطة بـ UID'
                                  : inv.status === 'revoked'
                                  ? 'ملغاة'
                                  : expired
                                  ? 'منتهية الصلاحية'
                                  : 'بانتظار قبول المستخدم'}
                              </span>
                            </div>
                            <div className="text-[11px] text-[var(--ink-muted)]">
                              تاريخ الدعوة: {new Date(inv.createdAtMs).toLocaleDateString('ar-SA')} • تنتهي:{' '}
                              {new Date(inv.expiresAtMs).toLocaleDateString('ar-SA')}
                              {inv.acceptedByUid ? ` • UID: ${inv.acceptedByUid}` : ''}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {inv.status === 'pending' && !expired && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void copyText(`inv-${inv.id}`, buildInviteShareUrl(inv))}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--accent)]"
                                  title="نسخ رابط الدعوة المباشر"
                                >
                                  {copiedId === `inv-${inv.id}` ? <Check className="h-3 w-3 text-emerald-600" /> : <Link2 className="h-3 w-3" />}
                                  نسخ الرابط
                                </button>
                                {canAct && (
                                  <button
                                    type="button"
                                    disabled={sendingInviteId === inv.id}
                                    onClick={async () => {
                                      setSendingInviteId(inv.id);
                                      try {
                                        const res = await sendAdminInviteEmail(inv.id);
                                        onToast(res.message, res.ok ? 'success' : 'info');
                                      } finally {
                                        setSendingInviteId(null);
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-50"
                                    title="إرسال الدعوة عبر خادم البريد (Resend)"
                                  >
                                    <Mail className="h-3 w-3" />
                                    {sendingInviteId === inv.id ? 'جارٍ الإرسال...' : 'إرسال بالبريد'}
                                  </button>
                                )}
                                <a
                                  href={buildMailtoHref(inv)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-2 py-1 text-[11px] text-[var(--ink)] hover:border-[var(--accent)]"
                                  title="إرسال الدعوة عبر تطبيق البريد"
                                >
                                  <Mail className="h-3 w-3" />
                                </a>
                                <a
                                  href={buildWhatsAppHref(inv)}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-600/30 bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-800 dark:text-emerald-300"
                                  title="إرسال الدعوة عبر واتساب"
                                >
                                  <MessageCircle className="h-3 w-3" />
                                </a>
                              </>
                            )}
                            {canAct && inv.status === 'pending' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await revokeAdminInvite(actor, inv);
                                  await onRefresh();
                                  onToast('تم إلغاء الدعوة.', 'success');
                                }}
                                className="rounded-lg border border-amber-500/30 px-2.5 py-1 text-[11px] text-amber-700 dark:text-amber-300"
                              >
                                إلغاء
                              </button>
                            )}
                            {canAct && (
                              <button
                                type="button"
                                onClick={async () => {
                                  await deleteAdminInvite(actor, inv);
                                  await onRefresh();
                                  onToast('تم حذف سجل الدعوة.', 'success');
                                }}
                                className="rounded-lg p-1.5 text-red-600 hover:bg-red-500/10"
                                title="حذف السجل"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <>
                <h3 className="text-sm font-bold text-[var(--ink)]">
                  فريق الإدارة ({displayedRoles.length})
                </h3>

                {/* Pinned read-only sole owner card */}
                {ownership && subTab === 'all' && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)]/35 p-3.5 text-xs">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 font-bold text-[var(--ink)]">
                        <Lock className="h-3.5 w-3.5 text-[var(--accent)]" />
                        <span dir="ltr">{ownership.ownerEmail}</span>
                        <span className="rounded-md bg-[var(--accent)] px-2 py-0.5 text-[10px] text-white">
                          المالك الوحيد
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 font-mono text-[11px] text-[var(--ink-muted)]" dir="ltr">
                        <span>UID: {ownership.ownerUid}</span>
                        <button
                          type="button"
                          onClick={() => void copyText('owner', ownership.ownerUid)}
                          className="rounded p-0.5 hover:text-[var(--ink)]"
                          title="نسخ UID"
                        >
                          {copiedId === 'owner' ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                        </button>
                      </div>
                    </div>
                    <span className="rounded-lg border border-[var(--accent)]/30 bg-[var(--surface-solid)] px-2.5 py-1 text-[10px] font-semibold text-[var(--accent)]">
                      محمي — يتغير عبر نقل الملكية فقط
                    </span>
                  </div>
                )}

                {displayedRoles.filter((r) => !ownership || r.uid !== ownership.ownerUid).length === 0 ? (
                  <div className="py-8 text-center text-xs text-[var(--ink-muted)]">
                    لا يوجد أعضاء إضافيون في هذا القسم بعد.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {displayedRoles
                      .filter((r) => !ownership || r.uid !== ownership.ownerUid)
                      .map((member) => {
                        const isProtectedOwner = member.role === 'super_admin' || member.uid === ownerUid;
                        const canManage = canManageTargetRole(
                          actor.role,
                          member.role,
                          actor.uid,
                          member.uid,
                          ownerUid
                        );
                        const lastActive = lastActivityByUid.get(member.uid);

                        return (
                          <div
                            key={member.uid}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-3.5 text-xs"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <Shield className="h-3.5 w-3.5 text-[var(--accent)]" />
                                <span className="font-bold text-[var(--ink)]">
                                  {member.displayName || member.email}
                                </span>
                                <span className="rounded-md border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                                  {ROLE_LABELS_AR[member.role]}
                                </span>
                                <span
                                  className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                                    member.status === 'suspended'
                                      ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  }`}
                                >
                                  {MEMBER_STATUS_LABELS_AR[member.status]}
                                </span>
                                {member.role === 'editor' && (
                                  <span className="rounded-md bg-[var(--surface-solid)] px-2 py-0.5 text-[10px] text-[var(--ink-muted)]">
                                    {member.canPublish ? 'مسموح له بالنشر' : 'مسودات فقط'}
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--ink-muted)]" dir="ltr">
                                <span>{member.email}</span>
                                <span>•</span>
                                <span className="font-mono">{member.uid}</span>
                                <button
                                  type="button"
                                  onClick={() => void copyText(member.uid, member.uid)}
                                  className="rounded p-0.5 hover:text-[var(--ink)]"
                                  title="نسخ UID"
                                >
                                  {copiedId === member.uid ? (
                                    <Check className="h-3 w-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="h-3 w-3" />
                                  )}
                                </button>
                              </div>
                              <div className="text-[11px] text-[var(--ink-muted)]">
                                تاريخ الإضافة: {new Date(member.createdAtMs).toLocaleDateString('ar-SA')}
                                {lastActive
                                  ? ` • آخر نشاط إداري: ${new Date(lastActive).toLocaleString('ar-SA')}`
                                  : ' • لا يوجد نشاط مسجل بعد'}
                              </div>
                            </div>

                            {isProtectedOwner ? (
                              <span className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent)]/30 px-2.5 py-1 text-[10px] font-semibold text-[var(--accent)]">
                                <Lock className="h-3 w-3" />
                                محمي
                              </span>
                            ) : canManage ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openEditMember(member)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--accent)]"
                                  title="تعديل الدور والصلاحيات"
                                >
                                  <Edit3 className="h-3 w-3" />
                                  تعديل
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReplacingMember(member);
                                    setReplaceEmail('');
                                    setReplaceName('');
                                    setReplaceRole(member.role === 'super_admin' ? 'admin' : member.role);
                                    setReplaceCanPublish(member.canPublish);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--surface-solid)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--accent)]"
                                  title="استبدال بحساب جديد"
                                >
                                  <ArrowLeftRight className="h-3 w-3" />
                                  تغيير
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleToggleStatus(member)}
                                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium ${
                                    member.status === 'suspended'
                                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                      : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                  }`}
                                  title={member.status === 'suspended' ? 'إعادة تفعيل' : 'إيقاف الحساب'}
                                >
                                  {member.status === 'suspended' ? (
                                    <>
                                      <PlayCircle className="h-3 w-3" />
                                      تفعيل
                                    </>
                                  ) : (
                                    <>
                                      <PauseCircle className="h-3 w-3" />
                                      إيقاف
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleRevokeMember(member)}
                                  className="rounded-lg border border-red-500/30 bg-red-500/10 p-1.5 text-red-700 dark:text-red-300"
                                  title="سحب الصلاحية وحذف الارتباط"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-[var(--ink-muted)]">للاطلاع فقط</span>
                            )}
                          </div>
                        );
                      })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Edit Member Modal */}
      {editingMember && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          onClick={() => setEditingMember(null)}
        >
          <div
            className="luxury-panel brass-hairline-top w-full max-w-md space-y-4 rounded-2xl p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--ink)]">تعديل صلاحيات العضو</h3>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="icon-btn h-8 w-8 rounded-lg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="text-xs text-[var(--ink-muted)]" dir="ltr">
              {editingMember.email}
            </div>
            <input
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              placeholder="الاسم الظاهر"
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)]"
            />
            <select
              value={editRole}
              onChange={(e) => setEditRole(e.target.value as Exclude<AdminRole, 'super_admin'>)}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)]"
            >
              {assignableRoles.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS_AR[r]}
                </option>
              ))}
            </select>
            {editRole === 'editor' && (
              <label className="flex items-center gap-2 text-xs text-[var(--ink)]">
                <input
                  type="checkbox"
                  checked={editCanPublish}
                  onChange={(e) => setEditCanPublish(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                السماح بنشر الكتب وإلغاء نشرها
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="rounded-xl border border-[var(--border-hairline)] px-4 py-2 text-xs"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSaveEditMember()}
                className="btn-brass rounded-xl px-5 py-2 text-xs font-semibold disabled:opacity-50"
              >
                حفظ التغييرات
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Replace Admin Modal */}
      {replacingMember && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          onClick={() => setReplacingMember(null)}
        >
          <div
            className="luxury-panel brass-hairline-top w-full max-w-md space-y-4 rounded-2xl p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[var(--ink)]">تغيير / استبدال عضو إداري</h3>
              <button
                type="button"
                onClick={() => setReplacingMember(null)}
                className="icon-btn h-8 w-8 rounded-lg"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
              سيتم سحب صلاحية <strong dir="ltr">{replacingMember.email}</strong> فوراً وإنشاء دعوة موثّقة للحساب البديل، دون حذف أي كتب أو صفحات أو بيانات قراء.
            </p>
            <input
              dir="ltr"
              type="email"
              value={replaceEmail}
              onChange={(e) => setReplaceEmail(e.target.value)}
              placeholder="replacement@gmail.com"
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)]"
            />
            <input
              value={replaceName}
              onChange={(e) => setReplaceName(e.target.value)}
              placeholder="اسم البديل"
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)]"
            />
            <select
              value={replaceRole}
              onChange={(e) => setReplaceRole(e.target.value as Exclude<AdminRole, 'super_admin'>)}
              className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)]"
            >
              {assignableRoles.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS_AR[r]}
                </option>
              ))}
            </select>
            {replaceRole === 'editor' && (
              <label className="flex items-center gap-2 text-xs text-[var(--ink)]">
                <input
                  type="checkbox"
                  checked={replaceCanPublish}
                  onChange={(e) => setReplaceCanPublish(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                منح صلاحية نشر الكتب
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setReplacingMember(null)}
                className="rounded-xl border border-[var(--border-hairline)] px-4 py-2 text-xs"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={submitting || !replaceEmail.trim()}
                onClick={() => void handleReplaceSubmit()}
                className="btn-brass rounded-xl px-5 py-2 text-xs font-semibold disabled:opacity-50"
              >
                إعادة التحقق وتنفيذ الاستبدال
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
