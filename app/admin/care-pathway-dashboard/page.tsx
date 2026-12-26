// app/admin/care-pathway-dashboard/page.tsx
// ✅ v12 — 26 ธ.ค. 2569: ข้อ 5 — ล็อกความหมาย progress dots ให้ตรงกับ care-pathway
//    - dot 5 "ติดตามผล" = มี appointment_followups เท่านั้น (ตัด records ออก) → ตรงกับ doneFlags[5] หน้า care-pathway
//    - dot 3 "ตั้งเป้าหมาย" = นับเฉพาะ goal_type='weekly_activity'
//    - เพิ่ม legend 6 ขั้นเหนือตารางหมวด 2 (อ่านได้ทันที ไม่ต้อง hover)
//    - ล็อกนิยามแต่ละขั้นด้วย comment กันแก้กลับ
//    - คงฟีเจอร์ v11 ครบ: หมวด 1-4, ปุ่มสร้างนัดหมายใหม่หมวด 3, timeout, nav state, pagination
'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase/client';
import {
  checkSession,
  getAccessibleHospitalIds,
  isSuperAdmin,
  getUserHospitalInfo,
  logout,
} from '@/lib/supabase/queries';
import {
  Users, CalendarCheck, CalendarX, TrendingUp, TrendingDown,
  AlertTriangle, Repeat, HelpCircle, ArrowRight, Loader2, Eye,
  UserCheck, Hospital, Building2, LogOut, Calendar, Clock,
  ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, CalendarPlus,
  RefreshCw, CheckCircle2,
} from 'lucide-react';

interface WatchlistPatient {
  id: string; hospital_number: string; first_name: string; last_name: string;
  pam_level: string; hospital_id: string; hospital_name: string;
  coach_id: string | null; coach_name: string | null;
  last_followup: string | null; days_overdue: number; next_appointment: string | null;
  stepsDone?: number; stepsTotal?: number; stepsDetail?: string[];
}
interface UpcomingAppointment {
  appointment_id: string; patient_id: string; appointment_date: string;
  appointment_type: string; status: string; hospital_number: string;
  first_name: string; last_name: string; pam_level: string;
  hospital_id: string; hospital_name: string;
  coach_id: string | null; coach_name: string | null; days_until: number;
}

const PAGE_SIZE = 10;
const LOAD_TIMEOUT_MS = 20000;

// ===== badge ระดับความพร้อม =====
const readinessBadgeClass = (level?: string | null) => {
  switch (level) {
    case 'L4': return 'bg-green-100 text-green-700';
    case 'L3': return 'bg-blue-100 text-blue-700';
    case 'L2': return 'bg-yellow-100 text-yellow-800';
    case 'L1': return 'bg-red-100 text-red-700';
    default: return 'bg-gray-100 text-gray-500';
  }
};
const readinessBadgeText = (level?: string | null) => {
  switch (level) {
    case 'L4': return 'ระดับ 4';
    case 'L3': return 'ระดับ 3';
    case 'L2': return 'ระดับ 2';
    case 'L1': return 'ระดับ 1';
    default: return 'ยังไม่ได้ประเมิน';
  }
};
const careStatus = (lastFollowup: string | null) => {
  if (!lastFollowup) return { label: 'ยังไม่เคยติดตาม', cls: 'bg-red-100 text-red-600', sub: '' };
  const d = new Date(lastFollowup);
  const diff = Math.floor((Date.now() - d.getTime()) / 86400000);
  return {
    label: 'ติดตามแล้ว',
    cls: 'bg-green-100 text-green-700',
    sub: `${d.toLocaleDateString('th-TH', { day: '2-digit', month: 'short', year: '2-digit' })}${diff >= 0 ? ` (${diff} วันก่อน)` : ''}`,
  };
};
const ProgressDots = ({ done, total, detail }: { done?: number; total?: number; detail?: string[] }) => {
  if (!total) return <span className="text-gray-400 text-xs">—</span>;
  const d = Math.min(done ?? 0, total);
  const dots = Math.min(total, 6);
  const filled = Math.round((d / total) * dots);
  const tip = detail && detail.length ? `ผ่าน: ${detail.join(' → ')}` : 'ยังไม่มีข้อมูล';
  return (
    <div className="flex items-center justify-center gap-2 flex-wrap" title={tip}>
      <div className="flex gap-1">
        {Array.from({ length: dots }).map((_, i) => (
          <span key={i} className={`w-2.5 h-2.5 rounded-full ${i < filled ? 'bg-green-500' : 'bg-gray-300'}`} />
        ))}
      </div>
      <span className={`text-xs font-bold ${d >= total ? 'text-green-600' : 'text-gray-600'}`}>{d}/{total}</span>
    </div>
  );
};

// ===== 6 ขั้นตอน care pathway (นิยามของ dots — ห้ามเปลี่ยนความหมายโดยไม่อัปเดตทั้งสองหน้า) =====
const CARE_PATHWAY_STEPS = [
  { key: 'register', label: 'ลงทะเบียน' },
  { key: 'screening', label: 'คัดกรอง/ประเมิน' },
  { key: 'goal', label: 'ตั้งเป้าหมาย' },
  { key: 'appointment', label: 'นัดหมาย' },
  { key: 'followup', label: 'ติดตามผล' },
  { key: 'reassess', label: 'ประเมินซ้ำ' },
] as const;
const STEPS_TOTAL = CARE_PATHWAY_STEPS.length;

async function idsWithRows(table: string, ids: string[], candidateCols: string[], extra?: (q: any) => any): Promise<Set<string>> {
  const out = new Set<string>();
  if (!ids.length) return out;
  for (const col of candidateCols) {
    let q = supabase.from(table).select(col).in(col, ids);
    if (extra) q = extra(q);
    const { data, error } = await q;
    if (!error && Array.isArray(data)) {
      data.forEach((r: any) => { if (r[col]) out.add(r[col]); });
      return out;
    }
  }
  return out;
}

// ============================================================
// ✅ v12: นิยาม dots ล็อกชัด — ตรงกับหน้า care-pathway รายคน
//   1 register    = อยู่ในระบบเสมอ (true)
//   2 screening   = มี screenings ≥ 1           (ตรงกับ doneFlags[0])
//   3 goal        = มี goals weekly_activity ≥ 1 (ตรงกับ doneFlags[3])
//   4 appointment = มี appointments ไม่ cancelled (ขั้นของ dashboard)
//   5 followup    = มี appointment_followups ≥ 1 (ตรงกับ doneFlags[5] — ไม่นับ records)
//   6 reassess    = มี screenings ≥ 2
// ============================================================
async function buildCarePathwayProgress(patientIds: string[]): Promise<Record<string, { done: number; total: number; detail: string[] }>> {
  const result: Record<string, { done: number; total: number; detail: string[] }> = {};
  if (!patientIds.length) return result;
  try {
    let scrCount: Record<string, number> = {};
    for (const col of ['user_id', 'patient_id']) {
      const { data, error } = await supabase.from('screenings').select(col).in(col, patientIds);
      if (!error && Array.isArray(data)) {
        data.forEach((r: any) => { scrCount[r[col]] = (scrCount[r[col]] || 0) + 1; });
        break;
      }
    }
    const screenedSet = new Set(Object.keys(scrCount));
    const reassessSet = new Set(Object.entries(scrCount).filter(([_, n]) => n >= 2).map(([id]) => id));
    // ✅ v12: นับเฉพาะเป้าหมายรายสัปดาห์
    const goalSet = await idsWithRows('goals', patientIds, ['user_id', 'patient_id'], (q) => q.eq('goal_type', 'weekly_activity'));
    const apptSet = await idsWithRows('appointments', patientIds, ['user_id', 'patient_id'], (q) => q.neq('status', 'cancelled'));
    // ✅ v12: ติดตามผล = appointment_followups เท่านั้น (ตัด records ออกให้ตรงกับ care-pathway)
    const followSet = await idsWithRows('appointment_followups', patientIds, ['user_id', 'patient_id']);
    patientIds.forEach((pid) => {
      const flags = {
        register: true,
        screening: screenedSet.has(pid),
        goal: goalSet.has(pid),
        appointment: apptSet.has(pid),
        followup: followSet.has(pid),
        reassess: reassessSet.has(pid),
      };
      const detail = CARE_PATHWAY_STEPS.filter((s) => flags[s.key as keyof typeof flags]).map((s) => s.label);
      result[pid] = { done: detail.length, total: STEPS_TOTAL, detail };
    });
  } catch (e) { console.warn('⚠️ [carePathwayProgress]', e); }
  return result;
}

// ===== จำตำแหน่งหน้าก่อนออก =====
const NAV_KEY = 'care-pathway-dashboard-nav';
interface NavState { overduePage: number; upcomingPage: number; scope: 'all' | 'mine'; days: number; }
function readNavState(): NavState | null {
  try {
    const raw = sessionStorage.getItem(NAV_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(NAV_KEY);
    const s = JSON.parse(raw);
    if (typeof s?.overduePage !== 'number' || typeof s?.upcomingPage !== 'number') return null;
    return {
      overduePage: Math.max(0, s.overduePage),
      upcomingPage: Math.max(0, s.upcomingPage),
      scope: s.scope === 'mine' ? 'mine' : 'all',
      days: [1, 2, 3, 4, 5].includes(s.days) ? s.days : 3,
    };
  } catch { return null; }
}
function applyScope(query: any, userData: any, currentScope: 'all' | 'mine', hIds: string[], isSuper: boolean) {
  if (currentScope === 'mine') return query.eq('coach_id', userData.id);
  if (!isSuper && hIds.length > 0) return query.in('hospital_id', hIds);
  return query;
}

export default function CarePathwayDashboardPage() {
  const router = useRouter();
  const [savedNav] = useState<NavState | null>(() => readNavState());
  const navConsumedRef = useRef(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [user, setUser] = useState<any>(null);
  const [userHospital, setUserHospital] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [overdueLoading, setOverdueLoading] = useState(false);
  const [upcomingLoading, setUpcomingLoading] = useState(false);
  const [onTimeLoading, setOnTimeLoading] = useState(false);
  const [stats, setStats] = useState({
    total_patients: 0, on_time_count: 0, overdue_count: 0,
    pam_increased: 0, pam_decreased: 0,
    active_recorders: 0, repeat_recorders: 0,
    obstacles_count: 0, opportunities_count: 0, other_count: 0,
  });
  const [overduePatients, setOverduePatients] = useState<WatchlistPatient[]>([]);
  const [overdueTotal, setOverdueTotal] = useState(0);
  const [overduePage, setOverduePage] = useState(savedNav?.overduePage ?? 0);
  const overdueTotalPages = Math.max(1, Math.ceil(overdueTotal / PAGE_SIZE));
  const [onTimePatients, setOnTimePatients] = useState<WatchlistPatient[]>([]);
  const [upcomingAppointments, setUpcomingAppointments] = useState<UpcomingAppointment[]>([]);
  const [upcomingTotal, setUpcomingTotal] = useState(0);
  const [upcomingPage, setUpcomingPage] = useState(savedNav?.upcomingPage ?? 0);
  const upcomingTotalPages = Math.max(1, Math.ceil(upcomingTotal / PAGE_SIZE));
  const [selectedDays, setSelectedDays] = useState<number>(savedNav?.days ?? 3);
  const [scope, setScope] = useState<'all' | 'mine'>(savedNav?.scope ?? 'all');
  const [hospitalIds, setHospitalIds] = useState<string[]>([]);
  const [isSuper, setIsSuper] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const saveNavState = () => {
    try {
      sessionStorage.setItem(NAV_KEY, JSON.stringify({ overduePage, upcomingPage, scope, days: selectedDays }));
    } catch { /* ignore */ }
  };

  useEffect(() => {
    try {
      const userData = checkSession();
      if (!userData) { router.push('/admin/login'); return; }
      if (!['admin', 'doctor', 'helper', 'osm'].includes(userData.role)) {
        alert('ไม่มีสิทธิ์เข้าถึง'); router.push('/admin/login'); return;
      }
      setUser(userData);
      loadUserHospital(userData.id);
      if (!savedNav) {
        const initialScope = ['doctor', 'helper', 'osm'].includes(userData.role) ? 'mine' : 'all';
        setScope(initialScope);
      }
    } catch (e: any) {
      console.error('❌ [auth]', e);
      setLoadError('ตรวจสอบ session ไม่สำเร็จ: ' + (e?.message || e));
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  const loadUserHospital = async (userId: string) => {
    try { const info = await getUserHospitalInfo(userId); setUserHospital(info); }
    catch (e) { console.error('❌ [loadUserHospital]', e); }
  };

  const handleLogout = () => { logout(); router.push('/admin/login'); };

  const loadStatsAndCounts = useCallback(async (userData: any, currentScope: 'all' | 'mine', hIds: string[], superFlag: boolean) => {
    const [statsRes, totalRes, overdueRes] = await Promise.all([
      supabase.from('v_care_pathway_stats').select('*').single(),
      applyScope(supabase.from('profiles').select('*', { count: 'exact', head: true }).eq('is_active', true), userData, currentScope, hIds, superFlag),
      applyScope(supabase.from('v_overdue_patients').select('*', { count: 'exact', head: true }), userData, currentScope, hIds, superFlag),
    ]);
    if (statsRes.error) console.warn('⚠️ [v_care_pathway_stats]', statsRes.error.message);
    if (totalRes.error) console.warn('⚠️ [profiles count]', totalRes.error.message);
    if (overdueRes.error) console.warn('⚠️ [v_overdue count]', overdueRes.error.message);
    const total = totalRes.count || 0;
    const overdue = overdueRes.count || 0;
    const v = statsRes.data || {};
    setStats({
      total_patients: total, on_time_count: Math.max(0, total - overdue), overdue_count: overdue,
      pam_increased: v.pam_increased || 0, pam_decreased: v.pam_decreased || 0,
      active_recorders: v.active_recorders || 0, repeat_recorders: v.repeat_recorders || 0,
      obstacles_count: v.obstacles_count || 0, opportunities_count: v.opportunities_count || 0, other_count: v.other_count || 0,
    });
  }, []);

  const loadOverduePage = useCallback(async (userData: any, currentScope: 'all' | 'mine', hIds: string[], superFlag: boolean, page: number) => {
    setOverdueLoading(true);
    try {
      const today = new Date(); today.setHours(0, 0, 0, 0);
      const todayStr = today.toISOString().split('T')[0];
      const [countRes, dataRes] = await Promise.all([
        applyScope(supabase.from('v_overdue_patients').select('*', { count: 'exact', head: true }), userData, currentScope, hIds, superFlag),
        applyScope(supabase.from('v_overdue_patients').select('*').order('days_overdue', { ascending: false }).range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1), userData, currentScope, hIds, superFlag),
      ]);
      if (dataRes.error) throw dataRes.error;
      let rows = dataRes.data || [];
      let safePage = page;
      if (rows.length === 0 && page > 0 && (countRes.count || 0) > 0) {
        const retry = await applyScope(
          supabase.from('v_overdue_patients').select('*').order('days_overdue', { ascending: false }).range(0, PAGE_SIZE - 1),
          userData, currentScope, hIds, superFlag
        );
        rows = retry.data || [];
        safePage = 0;
      }
      const coachIds = [...new Set(rows.map((p: any) => p.coach_id).filter(Boolean))] as string[];
      let coachNameMap: Record<string, string> = {};
      if (coachIds.length > 0) {
        const { data: coaches } = await supabase.from('doctors').select('user_id, full_name_th').in('user_id', coachIds);
        coachNameMap = Object.fromEntries((coaches || []).map((c: any) => [c.user_id, c.full_name_th]));
      }
      const patientIds = rows.map((p: any) => p.id);
      let nextMap: Record<string, string> = {};
      if (patientIds.length > 0) {
        const { data: appts } = await supabase.from('appointments').select('user_id, appointment_date').in('user_id', patientIds).eq('status', 'scheduled').gte('appointment_date', todayStr).order('appointment_date', { ascending: true });
        (appts || []).forEach((a: any) => { if (!nextMap[a.user_id]) nextMap[a.user_id] = a.appointment_date; });
      }
      const progressMap = await buildCarePathwayProgress(patientIds);
      setOverduePatients(rows.map((p: any) => ({
        ...p,
        coach_name: coachNameMap[p.coach_id] || null,
        next_appointment: nextMap[p.id] || null,
        stepsDone: progressMap[p.id]?.done,
        stepsTotal: progressMap[p.id]?.total,
        stepsDetail: progressMap[p.id]?.detail,
      })));
      setOverdueTotal(countRes.count || 0);
      setOverduePage(safePage);
    } catch (e) { console.error('❌ [loadOverduePage]', e); }
    finally { setOverdueLoading(false); }
  }, []);

  const loadOnTimeList = useCallback(async (userData: any, currentScope: 'all' | 'mine', hIds: string[], superFlag: boolean) => {
    setOnTimeLoading(true);
    try {
      const today = new Date(); today.setHours(0, 0, 0, 0);
      const todayStr = today.toISOString().split('T')[0];
      const { data: profs, error } = await applyScope(
        supabase.from('profiles')
          .select('id, hospital_number, first_name, last_name, pam_level, hospital_id, coach_id, hospitals(name)')
          .eq('is_active', true),
        userData, currentScope, hIds, superFlag
      );
      if (error) throw error;
      const list = profs || [];
      if (list.length === 0) { setOnTimePatients([]); return; }

      const ids = list.map((p: any) => p.id);
      let fuRows: any[] = [];
      for (let i = 0; i < ids.length; i += 500) {
        const { data } = await supabase.from('appointment_followups')
          .select('user_id, followup_date').in('user_id', ids.slice(i, i + 500));
        fuRows = fuRows.concat(data || []);
      }
      const lastMap: Record<string, string> = {};
      fuRows.forEach((r: any) => {
        if (!lastMap[r.user_id] || r.followup_date > lastMap[r.user_id]) lastMap[r.user_id] = r.followup_date;
      });

      const onTime = list.filter((p: any) => {
        const lf = lastMap[p.id];
        if (!lf) return false;
        const diff = Math.floor((today.getTime() - new Date(lf).getTime()) / 86400000);
        return diff <= 30;
      });
      if (onTime.length === 0) { setOnTimePatients([]); return; }

      const onTimeIds = onTime.map((p: any) => p.id);
      const coachIds = [...new Set(onTime.map((p: any) => p.coach_id).filter(Boolean))] as string[];
      let coachNameMap: Record<string, string> = {};
      if (coachIds.length > 0) {
        const { data: coaches } = await supabase.from('doctors').select('user_id, full_name_th').in('user_id', coachIds);
        coachNameMap = Object.fromEntries((coaches || []).map((c: any) => [c.user_id, c.full_name_th]));
      }
      let nextMap: Record<string, string> = {};
      const { data: appts } = await supabase.from('appointments')
        .select('user_id, appointment_date').in('user_id', onTimeIds)
        .eq('status', 'scheduled').gte('appointment_date', todayStr)
        .order('appointment_date', { ascending: true });
      (appts || []).forEach((a: any) => { if (!nextMap[a.user_id]) nextMap[a.user_id] = a.appointment_date; });
      const progressMap = await buildCarePathwayProgress(onTimeIds);

      setOnTimePatients(onTime.map((p: any) => {
        const lf = lastMap[p.id];
        const diff = Math.floor((today.getTime() - new Date(lf).getTime()) / 86400000);
        return {
          id: p.id,
          hospital_number: p.hospital_number,
          first_name: p.first_name,
          last_name: p.last_name,
          pam_level: p.pam_level,
          hospital_id: p.hospital_id,
          hospital_name: p.hospitals?.name || '-',
          coach_id: p.coach_id,
          coach_name: coachNameMap[p.coach_id] || null,
          last_followup: lf,
          days_overdue: diff,
          next_appointment: nextMap[p.id] || null,
          stepsDone: progressMap[p.id]?.done,
          stepsTotal: progressMap[p.id]?.total,
          stepsDetail: progressMap[p.id]?.detail,
        };
      }));
    } catch (e) { console.error('❌ [loadOnTimeList]', e); }
    finally { setOnTimeLoading(false); }
  }, []);

  const loadUpcomingPage = useCallback(async (userData: any, currentScope: 'all' | 'mine', hIds: string[], superFlag: boolean, page: number, days: number) => {
    setUpcomingLoading(true);
    try {
      const today = new Date(); today.setHours(0, 0, 0, 0);
      const until = new Date(today); until.setDate(today.getDate() + days);
      const todayStr = today.toISOString().split('T')[0];
      const untilStr = until.toISOString().split('T')[0];
      const [countRes, dataRes] = await Promise.all([
        applyScope(supabase.from('v_upcoming_appointments').select('*', { count: 'exact', head: true }).gte('appointment_date', todayStr).lte('appointment_date', untilStr), userData, currentScope, hIds, superFlag),
        applyScope(supabase.from('v_upcoming_appointments').select('*').gte('appointment_date', todayStr).lte('appointment_date', untilStr).order('days_until', { ascending: true }).range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1), userData, currentScope, hIds, superFlag),
      ]);
      if (dataRes.error) throw dataRes.error;
      let rows = (dataRes.data || []) as UpcomingAppointment[];
      let safePage = page;
      if (rows.length === 0 && page > 0 && (countRes.count || 0) > 0) {
        const retry = await applyScope(
          supabase.from('v_upcoming_appointments').select('*').gte('appointment_date', todayStr).lte('appointment_date', untilStr).order('days_until', { ascending: true }).range(0, PAGE_SIZE - 1),
          userData, currentScope, hIds, superFlag
        );
        rows = (retry.data || []) as UpcomingAppointment[];
        safePage = 0;
      }
      setUpcomingAppointments(rows);
      setUpcomingTotal(countRes.count || 0);
      setUpcomingPage(safePage);
    } catch (e) { console.error('❌ [loadUpcomingPage]', e); }
    finally { setUpcomingLoading(false); }
  }, []);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    timeoutRef.current = setTimeout(() => {
      if (!cancelled) {
        setLoadError('โหลดข้อมูลเกิน 20 วินาที — กรุณากดลองใหม่');
        setLoading(false);
      }
    }, LOAD_TIMEOUT_MS);
    (async () => {
      setLoading(true); setLoadError('');
      try {
        const hIds = await getAccessibleHospitalIds(user.id);
        const s = isSuperAdmin(user);
        if (cancelled) return;
        setHospitalIds(hIds);
        setIsSuper(s);
        await loadStatsAndCounts(user, scope, hIds, s);
        const startOverdue = !navConsumedRef.current ? (savedNav?.overduePage ?? 0) : 0;
        const startUpcoming = !navConsumedRef.current ? (savedNav?.upcomingPage ?? 0) : 0;
        navConsumedRef.current = true;
        await Promise.all([
          loadOverduePage(user, scope, hIds, s, startOverdue),
          loadUpcomingPage(user, scope, hIds, s, startUpcoming, selectedDays),
          loadOnTimeList(user, scope, hIds, s),
        ]);
      } catch (e: any) {
        console.error('❌ [CarePathwayDashboard]', e);
        if (!cancelled) setLoadError('โหลดข้อมูลไม่สำเร็จ: ' + (e?.message || String(e)));
      } finally {
        if (timeoutRef.current) clearTimeout(timeoutRef.current);
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; if (timeoutRef.current) clearTimeout(timeoutRef.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, scope, selectedDays, reloadKey]);

  const changeOverduePage = (p: number) => {
    if (!user || p < 0 || p >= overdueTotalPages || p === overduePage) return;
    loadOverduePage(user, scope, hospitalIds, isSuper, p);
  };
  const changeUpcomingPage = (p: number) => {
    if (!user || p < 0 || p >= upcomingTotalPages || p === upcomingPage) return;
    loadUpcomingPage(user, scope, hospitalIds, isSuper, p, selectedDays);
  };
  const switchScope = (s: 'all' | 'mine') => { if (s !== scope) setScope(s); };

  const getPageNumbers = (totalPages: number, currentPage: number) => {
    const pages: (number | string)[] = [];
    const maxVisible = 5;
    if (totalPages <= maxVisible) { for (let i = 0; i < totalPages; i++) pages.push(i); }
    else if (currentPage < 3) { for (let i = 0; i < maxVisible - 1; i++) pages.push(i); pages.push('...'); pages.push(totalPages - 1); }
    else if (currentPage > totalPages - 4) { pages.push(0); pages.push('...'); for (let i = totalPages - maxVisible + 1; i < totalPages; i++) pages.push(i); }
    else { pages.push(0); pages.push('...'); for (let i = currentPage - 1; i <= currentPage + 1; i++) pages.push(i); pages.push('...'); pages.push(totalPages - 1); }
    return pages;
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <Loader2 className="w-12 h-12 animate-spin text-blue-500 mx-auto mb-4" />
          <p className="text-gray-600">กำลังโหลดข้อมูลภาพรวม...</p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center max-w-lg bg-white rounded-xl shadow-lg p-8 border border-red-100">
          <AlertTriangle className="w-14 h-14 mx-auto mb-4 text-red-400" />
          <h2 className="text-xl font-bold text-gray-800 mb-2">โหลดข้อมูลไม่สำเร็จ</h2>
          <p className="text-sm text-gray-500 mb-4 break-all">{loadError}</p>
          <div className="flex gap-2 justify-center">
            <button onClick={() => setReloadKey((k) => k + 1)} className="flex items-center gap-2 px-5 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600">
              <RefreshCw className="w-4 h-4" /> ลองใหม่
            </button>
            <button onClick={() => router.push('/admin/dashboard')} className="px-5 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300">กลับ Dashboard</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-12">
      <div className="bg-white shadow-sm border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 py-6">
          <button onClick={() => router.push('/admin/dashboard')} className="flex items-center gap-2 text-gray-600 hover:text-gray-800 mb-4">
            <ArrowRight className="w-4 h-4 rotate-180" /> กลับ Dashboard
          </button>
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div>
              <h1 className="text-2xl font-bold text-gray-800">📊 ภาพรวมการติดตามดูแลผู้รับบริการ</h1>
              <p className="text-sm text-gray-500">สรุปผลการดูแลผู้รับบริการตามเส้นทางสุขภาพ (ข้อมูลย้อนหลัง 30 วัน)</p>
            </div>
            <div className="flex items-center gap-4 flex-wrap">
              <div className="flex rounded-lg border border-gray-300 overflow-hidden text-sm font-medium bg-white">
                <button onClick={() => switchScope('all')} className={`px-4 py-2 transition-colors ${scope === 'all' ? 'bg-blue-600 text-white' : 'text-gray-700 hover:bg-gray-50'}`}>🏥 ทั้งหมด</button>
                <button onClick={() => switchScope('mine')} className={`px-4 py-2 transition-colors ${scope === 'mine' ? 'bg-purple-600 text-white' : 'text-gray-700 hover:bg-gray-50'}`}>👤 ในการดูแลของฉัน</button>
              </div>
              <div className="text-right bg-gradient-to-l from-blue-50 to-indigo-50 px-4 py-3 rounded-xl border border-blue-200">
                <div className="flex items-center gap-2 mb-2">
                  <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center"> <UserCheck className="w-5 h-5 text-blue-600" /> </div>
                  <div>
                    <p className="font-semibold text-gray-800">{user?.full_name_th || 'ผู้ดูแลระบบ'}</p>
                    <p className="text-xs text-gray-500">{user?.role === 'admin' ? '👑 ผู้ดูแลระบบ' : user?.role === 'doctor' ? '👨‍⚕️ แพทย์' : user?.role === 'osm' ? '🏘️ อสม.' : '👩‍💼 เจ้าหน้าที่'}</p>
                  </div>
                </div>
                {userHospital ? (
                  <div className="border-t border-blue-200 pt-2 mt-2">
                    <div className="flex items-center gap-1 mb-1">
                      <Hospital className="w-3 h-3 text-blue-600" />
                      <span className="text-xs text-gray-600 font-medium">{userHospital.name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {userHospital.type === 'main' ? <span className="px-2 py-1 bg-blue-100 text-blue-700 rounded text-xs font-semibold">🏥 แม่ข่าย</span> : <span className="px-2 py-1 bg-green-100 text-green-700 rounded text-xs font-semibold">🏥 ลูกข่าย</span>}
                      {userHospital.type === 'sub' && userHospital.parent_hospital && (
                        <div className="flex items-center gap-1 text-xs text-gray-500">
                          <Building2 className="w-3 h-3" />
                          <span>แม่ข่าย: {userHospital.parent_hospital.name}</span>
                        </div>
                      )}
                    </div>
                  </div>
                ) : <p className="text-xs text-gray-400 mt-2">ไม่สังกัดโรงพยาบาล</p>}
              </div>
              <button onClick={handleLogout} className="flex items-center gap-2 px-4 py-3 bg-red-500 text-white rounded-xl hover:bg-red-600 transition-all shadow-lg">
                <LogOut className="w-4 h-4" /> ออกจากระบบ
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-8 space-y-8">
        {/* ===== ผู้รับบริการใกล้ถึงวันนัด ===== */}
        <div>
          <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
            <h2 className="text-lg font-bold text-gray-800 flex items-center gap-2 flex-wrap">
              <Calendar className="w-5 h-5 text-cyan-600" />
              ผู้รับบริการใกล้ถึงวันนัด
              <span className="px-3 py-1 bg-cyan-100 text-cyan-700 rounded-full text-sm font-bold">{upcomingTotal} คน</span>
              {scope === 'mine' && <span className="px-3 py-1 bg-purple-100 text-purple-700 rounded-full text-xs font-semibold">👤 ในการดูแลของฉัน</span>}
            </h2>
            <div className="flex items-center gap-2">
              <label className="text-sm font-medium text-gray-700">แสดงผู้รับบริการที่นัดภายใน:</label>
              <select value={selectedDays} onChange={(e) => { setSelectedDays(Number(e.target.value)); setUpcomingPage(0); }} className="px-4 py-2 border border-gray-300 rounded-lg bg-white text-sm font-medium focus:ring-2 focus:ring-cyan-500">
                {[1, 2, 3, 4, 5].map((d) => <option key={d} value={d}>{d} วัน</option>)}
              </select>
            </div>
          </div>
          <div className="bg-white rounded-xl shadow-sm border overflow-hidden relative">
            {upcomingLoading && <div className="absolute inset-0 bg-white/60 z-10 flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-cyan-500" /></div>}
            {upcomingAppointments.length === 0 && !upcomingLoading ? (
              <div className="p-8 text-center text-gray-500">
                <CalendarCheck className="w-12 h-12 mx-auto mb-3 text-gray-300" />
                <p>ไม่มีผู้รับบริการที่นัดหมายใน {selectedDays} วันนี้</p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 border-b">
                      <tr>
                        <th className="px-6 py-3 text-left font-semibold text-gray-700">HN</th>
                        <th className="px-6 py-3 text-left font-semibold text-gray-700">ชื่อ-นามสกุล</th>
                        <th className="px-6 py-3 text-center font-semibold text-gray-700">ระดับความพร้อม</th>
                        <th className="px-6 py-3 text-center font-semibold text-gray-700">โรงพยาบาล</th>
                        <th className="px-6 py-3 text-center font-semibold text-gray-700">โค้ช</th>
                        <th className="px-6 py-3 text-center font-semibold text-gray-700">วันนัด</th>
                        <th className="px-6 py-3 text-center font-semibold text-gray-700">เหลือ</th>
                        <th className="px-6 py-3 text-center font-semibold text-gray-700">จัดการ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {upcomingAppointments.map((a) => (
                        <tr key={a.appointment_id} className="hover:bg-cyan-50/50 transition-colors">
                          <td className="px-6 py-3 font-mono text-gray-600">{a.hospital_number}</td>
                          <td className="px-6 py-3 font-medium text-gray-800">{a.first_name} {a.last_name}</td>
                          <td className="px-6 py-3 text-center">
                            <span className={`inline-block px-2 py-1 rounded-full text-xs font-bold whitespace-nowrap ${readinessBadgeClass(a.pam_level)}`}>
                              {readinessBadgeText(a.pam_level)}
                            </span>
                          </td>
                          <td className="px-6 py-3 text-center text-gray-600">{a.hospital_name}</td>
                          <td className="px-6 py-3 text-center text-gray-600">{a.coach_name || '—'}</td>
                          <td className="px-6 py-3 text-center"><span className="px-2 py-1 bg-cyan-100 text-cyan-700 rounded-full text-xs font-medium">{new Date(a.appointment_date).toLocaleDateString('th-TH')}</span></td>
                          <td className="px-6 py-3 text-center"><span className={`px-2 py-1 rounded-full text-xs font-bold ${a.days_until <= 1 ? 'bg-red-100 text-red-700' : a.days_until <= 3 ? 'bg-orange-100 text-orange-700' : 'bg-cyan-100 text-cyan-700'}`}>{a.days_until === 0 ? 'วันนี้!' : `${a.days_until} วัน`}</span></td>
                          <td className="px-6 py-3 text-center">
                            <button onClick={() => { saveNavState(); router.push(`/admin/appointments/followup/${a.patient_id}?appointment_id=${a.appointment_id}&from=care-pathway-dashboard`); }} className="inline-flex items-center gap-1 px-3 py-1.5 bg-cyan-500 text-white rounded-lg text-xs hover:bg-cyan-600 transition-colors">
                              <Clock className="w-3 h-3" /> ติดตาม
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {upcomingTotalPages > 1 && (
                  <div className="px-6 py-4 border-t bg-gray-50 flex items-center justify-between flex-wrap gap-4">
                    <div className="text-sm text-gray-600">แสดง {upcomingPage * PAGE_SIZE + 1} - {Math.min((upcomingPage + 1) * PAGE_SIZE, upcomingTotal)} จาก {upcomingTotal.toLocaleString()} คน <span className="text-gray-400 ml-2">(หน้า {upcomingPage + 1} / {upcomingTotalPages})</span></div>
                    <div className="flex items-center gap-2">
                      <button onClick={() => changeUpcomingPage(0)} disabled={upcomingPage === 0} className="p-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-50" title="หน้าแรก"><ChevronsLeft className="w-4 h-4" /></button>
                      <button onClick={() => changeUpcomingPage(upcomingPage - 1)} disabled={upcomingPage === 0} className="px-3 py-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-50 text-sm flex items-center gap-1"><ChevronLeft className="w-4 h-4" /> ก่อนหน้า</button>
                      <div className="flex gap-1">
                        {getPageNumbers(upcomingTotalPages, upcomingPage).map((pageNum, idx) => {
                          if (pageNum === '...') return <span key={`u-${idx}`} className="px-3 py-2 text-gray-400">...</span>;
                          const p = pageNum as number;
                          return <button key={p} onClick={() => changeUpcomingPage(p)} className={`px-3 py-2 rounded-lg text-sm font-medium ${upcomingPage === p ? 'bg-cyan-500 text-white' : 'bg-white border border-gray-300 hover:bg-gray-50'}`}>{p + 1}</button>;
                        })}
                      </div>
                      <button onClick={() => changeUpcomingPage(upcomingPage + 1)} disabled={upcomingPage >= upcomingTotalPages - 1} className="px-3 py-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-50 text-sm flex items-center gap-1">ถัดไป <ChevronRight className="w-4 h-4" /></button>
                      <button onClick={() => changeUpcomingPage(upcomingTotalPages - 1)} disabled={upcomingPage >= upcomingTotalPages - 1} className="p-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-50" title="หน้าสุดท้าย"><ChevronsRight className="w-4 h-4" /></button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* ===== หมวดที่ 1 ===== */}
        <div>
          <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2 flex-wrap">
            <Users className="w-5 h-5 text-blue-600" /> หมวดที่ 1: สรุปตัวเลขภาพรวม
            {scope === 'mine' && <span className="px-3 py-1 bg-purple-100 text-purple-700 rounded-full text-xs font-semibold">👤 ในการดูแลของฉัน</span>}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="bg-white rounded-xl shadow-sm border p-5 flex items-center gap-4">
              <div className="w-12 h-12 bg-blue-100 rounded-full flex items-center justify-center"><Users className="w-6 h-6 text-blue-600" /></div>
              <div><p className="text-sm text-gray-500">ผู้รับบริการในระบบ</p><p className="text-2xl font-bold text-gray-800">{stats.total_patients.toLocaleString()}</p></div>
            </div>
            <div className="bg-white rounded-xl shadow-sm border p-5 flex items-center gap-4">
              <div className="w-12 h-12 bg-green-100 rounded-full flex items-center justify-center"><CalendarCheck className="w-6 h-6 text-green-600" /></div>
              <div><p className="text-sm text-gray-500">มาตามนัด (≤30 วัน)</p><p className="text-2xl font-bold text-green-600">{stats.on_time_count.toLocaleString()}</p></div>
            </div>
            <div className="bg-white rounded-xl shadow-sm border p-5 flex items-center gap-4">
              <div className="w-12 h-12 bg-red-100 rounded-full flex items-center justify-center"><CalendarX className="w-6 h-6 text-red-600" /></div>
              <div><p className="text-sm text-gray-500">เลยกำหนด (&gt;30 วัน)</p><p className="text-2xl font-bold text-red-600">{stats.overdue_count.toLocaleString()}</p></div>
            </div>
            <div className="bg-white rounded-xl shadow-sm border p-5 flex items-center gap-4">
              <div className="w-12 h-12 bg-emerald-100 rounded-full flex items-center justify-center"><TrendingUp className="w-6 h-6 text-emerald-600" /></div>
              <div><p className="text-sm text-gray-500">ระดับความพร้อมเพิ่มขึ้น (เดือนนี้)</p><p className="text-2xl font-bold text-emerald-600">{stats.pam_increased.toLocaleString()}</p></div>
            </div>
            <div className="bg-white rounded-xl shadow-sm border p-5 flex items-center gap-4">
              <div className="w-12 h-12 bg-rose-100 rounded-full flex items-center justify-center"><TrendingDown className="w-6 h-6 text-rose-600" /></div>
              <div><p className="text-sm text-gray-500">ระดับความพร้อมลดลง (เดือนนี้)</p><p className="text-2xl font-bold text-rose-600">{stats.pam_decreased.toLocaleString()}</p></div>
            </div>
          </div>
          <div className="mt-3 text-xs text-gray-500 flex items-center gap-2 flex-wrap">
            <span>ตรวจสอบยอดรวม:</span>
            <span className={`font-bold ${stats.on_time_count + stats.overdue_count === stats.total_patients ? 'text-green-600' : 'text-amber-600'}`}>
              {stats.on_time_count + stats.overdue_count === stats.total_patients ? `✅ ${stats.on_time_count} + ${stats.overdue_count} = ${stats.total_patients} ครบถ้วน` : `⚠️ ${stats.on_time_count} + ${stats.overdue_count} ≠ ${stats.total_patients}`}
            </span>
            <span className="text-gray-400">· รายชื่อครบทุกคนที่ หมวด 2 (เลยกำหนด) + หมวด 3 (มาตามนัด)</span>
          </div>
        </div>

        {/* ===== ✅ v12: Legend ความก้าวหน้า 6 ขั้น ===== */}
        <div className="bg-white rounded-xl shadow-sm border p-4">
          <p className="text-xs font-semibold text-gray-600 mb-2">🟢 ความก้าวหน้า 6 ขั้น (จุดเขียว = ทำแล้ว · hover ที่จุดดูรายละเอียดได้):</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
            {CARE_PATHWAY_STEPS.map((s, i) => (
              <span key={s.key} className="flex items-center gap-1.5">
                <span className="w-4 h-4 rounded-full bg-green-100 border border-green-300 text-[9px] flex items-center justify-center font-bold text-green-700">{i + 1}</span>
                {s.label}
              </span>
            ))}
          </div>
          <p className="text-[11px] text-gray-400 mt-2">
            หมายเหตุ: "ติดตามผล" นับเฉพาะบันทึกการติดตามโดยเจ้าหน้าที่ (ไม่รวมการติ๊กกิจกรรมรายวัน) — ตรงกับขั้นที่ 6 ของหน้า Care Pathway รายคน
          </p>
        </div>

        {/* ===== หมวดที่ 2: Watchlist (เลยกำหนด) ===== */}
        <div>
          <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2 flex-wrap">
            <AlertTriangle className="w-5 h-5 text-red-500" />
            หมวดที่ 2: ผู้รับบริการที่ต้องให้ความสนใจ (เลยกำหนด &gt;30 วัน / ไม่เคยติดตาม)
            <span className="px-3 py-1 bg-red-100 text-red-700 rounded-full text-sm font-bold">ทั้งหมด {overdueTotal.toLocaleString()} คน</span>
            {scope === 'mine' && <span className="px-3 py-1 bg-purple-100 text-purple-700 rounded-full text-xs font-semibold">👤 ในการดูแลของฉัน</span>}
          </h2>
          <div className="bg-white rounded-xl shadow-sm border overflow-hidden relative">
            {overdueLoading && <div className="absolute inset-0 bg-white/60 z-10 flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-red-500" /></div>}
            {overduePatients.length === 0 && !overdueLoading ? (
              <div className="p-8 text-center text-gray-500">
                <CalendarCheck className="w-12 h-12 mx-auto mb-3 text-green-400" />
                <p>ยอดเยี่ยม! ไม่มีผู้รับบริการที่เลยกำหนดการติดตาม</p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50 border-b">
                      <tr>
                        <th className="px-4 py-3 text-left font-semibold text-gray-700">HN</th>
                        <th className="px-4 py-3 text-left font-semibold text-gray-700">ชื่อ-นามสกุล</th>
                        <th className="px-4 py-3 text-center font-semibold text-gray-700">ระดับความพร้อม</th>
                        <th className="px-4 py-3 text-center font-semibold text-gray-700">สถานะการดูแล</th>
                        <th className="px-4 py-3 text-center font-semibold text-gray-700" title="จำนวนขั้นตอน Care Pathway ที่ทำแล้ว (จาก 6 ขั้นตอน)">ความก้าวหน้า</th>
                        <th className="px-4 py-3 text-center font-semibold text-gray-700">โรงพยาบาล</th>
                        <th className="px-4 py-3 text-center font-semibold text-gray-700">โค้ชผู้ดูแล</th>
                        <th className="px-4 py-3 text-center font-semibold text-gray-700">วันนัดถัดไป</th>
                        <th className="px-4 py-3 text-center font-semibold text-gray-700">เลยกำหนด</th>
                        <th className="px-4 py-3 text-center font-semibold text-gray-700">จัดการ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {overduePatients.map((p) => {
                        const cs = careStatus(p.last_followup);
                        return (
                          <tr key={p.id} className="hover:bg-red-50/50 transition-colors">
                            <td className="px-4 py-3 font-mono text-gray-600">{p.hospital_number}</td>
                            <td className="px-4 py-3 font-medium text-gray-800">{p.first_name} {p.last_name}</td>
                            <td className="px-4 py-3 text-center">
                              <span className={`inline-block px-2 py-1 rounded-full text-xs font-bold whitespace-nowrap ${readinessBadgeClass(p.pam_level)}`}>
                                {readinessBadgeText(p.pam_level)}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-center">
                              <span className={`inline-block px-2 py-1 rounded-full text-xs font-bold whitespace-nowrap ${cs.cls}`}>{cs.label}</span>
                              {cs.sub && <div className="text-[10px] text-gray-500 mt-0.5">{cs.sub}</div>}
                            </td>
                            <td className="px-4 py-3 text-center">
                              <ProgressDots done={p.stepsDone} total={p.stepsTotal} detail={p.stepsDetail} />
                            </td>
                            <td className="px-4 py-3 text-center text-gray-600">{p.hospital_name || '-'}</td>
                            <td className="px-4 py-3 text-center text-gray-600">{p.coach_name || '—'}</td>
                            <td className="px-4 py-3 text-center">
                              {p.next_appointment ? <span className="px-2 py-1 bg-amber-100 text-amber-700 rounded-full text-xs font-medium">{new Date(p.next_appointment).toLocaleDateString('th-TH')}</span> : <span className="text-gray-400 text-xs">—</span>}
                            </td>
                            <td className="px-4 py-3 text-center">
                              <span className="inline-flex items-center gap-1 px-2 py-1 bg-red-100 text-red-700 rounded-full text-xs font-bold">
                                <CalendarX className="w-3 h-3" />
                                {p.days_overdue === 999 ? 'ไม่เคยติดตาม' : `${p.days_overdue} วัน`}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-center">
                              <div className="inline-flex items-center gap-2">
                                <button onClick={() => { saveNavState(); router.push(`/admin/patients/${p.id}/care-pathway?from=care-pathway-dashboard`); }} className="inline-flex items-center gap-1 px-3 py-1.5 bg-blue-500 text-white rounded-lg text-xs hover:bg-blue-600 transition-colors">
                                  <Eye className="w-3 h-3" /> ดูรายละเอียด
                                </button>
                                <button onClick={() => { saveNavState(); router.push(`/admin/appointments/new?patient_id=${p.id}&coach_id=${p.coach_id || ''}&from=care-pathway-dashboard`); }} className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-500 text-white rounded-lg text-xs hover:bg-emerald-600 transition-colors">
                                  <CalendarPlus className="w-3 h-3" /> สร้างนัดหมายใหม่
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {overdueTotalPages > 1 && (
                  <div className="px-6 py-4 border-t bg-gray-50 flex items-center justify-between flex-wrap gap-4">
                    <div className="text-sm text-gray-600">แสดง {overduePage * PAGE_SIZE + 1} - {Math.min((overduePage + 1) * PAGE_SIZE, overdueTotal)} จาก {overdueTotal.toLocaleString()} คน <span className="text-gray-400 ml-2">(หน้า {overduePage + 1} / {overdueTotalPages})</span></div>
                    <div className="flex items-center gap-2">
                      <button onClick={() => changeOverduePage(0)} disabled={overduePage === 0} className="p-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-50" title="หน้าแรก"><ChevronsLeft className="w-4 h-4" /></button>
                      <button onClick={() => changeOverduePage(overduePage - 1)} disabled={overduePage === 0} className="px-3 py-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-50 text-sm flex items-center gap-1"><ChevronLeft className="w-4 h-4" /> ก่อนหน้า</button>
                      <div className="flex gap-1">
                        {getPageNumbers(overdueTotalPages, overduePage).map((pageNum, idx) => {
                          if (pageNum === '...') return <span key={`o-${idx}`} className="px-3 py-2 text-gray-400">...</span>;
                          const p = pageNum as number;
                          return <button key={p} onClick={() => changeOverduePage(p)} className={`px-3 py-2 rounded-lg text-sm font-medium ${overduePage === p ? 'bg-red-500 text-white' : 'bg-white border border-gray-300 hover:bg-gray-50'}`}>{p + 1}</button>;
                        })}
                      </div>
                      <button onClick={() => changeOverduePage(overduePage + 1)} disabled={overduePage >= overdueTotalPages - 1} className="px-3 py-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-50 text-sm flex items-center gap-1">ถัดไป <ChevronRight className="w-4 h-4" /></button>
                      <button onClick={() => changeOverduePage(overdueTotalPages - 1)} disabled={overduePage >= overdueTotalPages - 1} className="p-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-100 disabled:opacity-50" title="หน้าสุดท้าย"><ChevronsRight className="w-4 h-4" /></button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* ===== หมวดที่ 3: ผู้ที่มาตามนัด (≤30 วัน) ===== */}
        <div>
          <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2 flex-wrap">
            <CheckCircle2 className="w-5 h-5 text-green-600" />
            หมวดที่ 3: ผู้รับบริการที่มาตามนัด (≤30 วัน)
            <span className="px-3 py-1 bg-green-100 text-green-700 rounded-full text-sm font-bold">{onTimePatients.length} คน</span>
            {scope === 'mine' && <span className="px-3 py-1 bg-purple-100 text-purple-700 rounded-full text-xs font-semibold">👤 ในการดูแลของฉัน</span>}
          </h2>
          <div className="bg-white rounded-xl shadow-sm border overflow-hidden relative">
            {onTimeLoading && <div className="absolute inset-0 bg-white/60 z-10 flex items-center justify-center"><Loader2 className="w-8 h-8 animate-spin text-green-500" /></div>}
            {onTimePatients.length === 0 && !onTimeLoading ? (
              <div className="p-8 text-center text-gray-500">
                <CalendarCheck className="w-12 h-12 mx-auto mb-3 text-gray-300" />
                <p>ไม่มีผู้รับบริการที่มาตามนัดในช่วง 30 วัน</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50 border-b">
                    <tr>
                      <th className="px-4 py-3 text-left font-semibold text-gray-700">HN</th>
                      <th className="px-4 py-3 text-left font-semibold text-gray-700">ชื่อ-นามสกุล</th>
                      <th className="px-4 py-3 text-center font-semibold text-gray-700">ระดับความพร้อม</th>
                      <th className="px-4 py-3 text-center font-semibold text-gray-700">ติดตามล่าสุด</th>
                      <th className="px-4 py-3 text-center font-semibold text-gray-700">ความก้าวหน้า</th>
                      <th className="px-4 py-3 text-center font-semibold text-gray-700">โรงพยาบาล</th>
                      <th className="px-4 py-3 text-center font-semibold text-gray-700">โค้ชผู้ดูแล</th>
                      <th className="px-4 py-3 text-center font-semibold text-gray-700">วันนัดถัดไป</th>
                      <th className="px-4 py-3 text-center font-semibold text-gray-700">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {onTimePatients.map((p) => (
                      <tr key={p.id} className="hover:bg-green-50/50 transition-colors">
                        <td className="px-4 py-3 font-mono text-gray-600">{p.hospital_number}</td>
                        <td className="px-4 py-3 font-medium text-gray-800">{p.first_name} {p.last_name}</td>
                        <td className="px-4 py-3 text-center">
                          <span className={`inline-block px-2 py-1 rounded-full text-xs font-bold whitespace-nowrap ${readinessBadgeClass(p.pam_level)}`}>
                            {readinessBadgeText(p.pam_level)}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span className="inline-flex items-center gap-1 px-2 py-1 bg-green-100 text-green-700 rounded-full text-xs font-bold">
                            <CheckCircle2 className="w-3 h-3" />
                            {p.days_overdue === 0 ? 'วันนี้' : `${p.days_overdue} วันก่อน`}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <ProgressDots done={p.stepsDone} total={p.stepsTotal} detail={p.stepsDetail} />
                        </td>
                        <td className="px-4 py-3 text-center text-gray-600">{p.hospital_name || '-'}</td>
                        <td className="px-4 py-3 text-center text-gray-600">{p.coach_name || '—'}</td>
                        <td className="px-4 py-3 text-center">
                          {p.next_appointment ? <span className="px-2 py-1 bg-amber-100 text-amber-700 rounded-full text-xs font-medium">{new Date(p.next_appointment).toLocaleDateString('th-TH')}</span> : <span className="text-gray-400 text-xs">—</span>}
                        </td>
                        <td className="px-4 py-3 text-center">
                          <div className="inline-flex items-center gap-2">
                            <button onClick={() => { saveNavState(); router.push(`/admin/patients/${p.id}/care-pathway?from=care-pathway-dashboard`); }} className="inline-flex items-center gap-1 px-3 py-1.5 bg-blue-500 text-white rounded-lg text-xs hover:bg-blue-600 transition-colors">
                              <Eye className="w-3 h-3" /> ดูรายละเอียด
                            </button>
                            <button onClick={() => { saveNavState(); router.push(`/admin/appointments/new?patient_id=${p.id}&coach_id=${p.coach_id || ''}&from=care-pathway-dashboard`); }} className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-500 text-white rounded-lg text-xs hover:bg-emerald-600 transition-colors">
                              <CalendarPlus className="w-3 h-3" /> สร้างนัดหมายใหม่
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        {/* ===== หมวดที่ 4 ===== */}
        <div>
          <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
            <Repeat className="w-5 h-5 text-purple-600" /> หมวดที่ 4: สถิติการทำซ้ำและเหตุผล (ย้อนหลัง 30 วัน)
          </h2>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-xl shadow-sm border p-6">
              <h3 className="text-md font-bold text-gray-800 mb-4 flex items-center gap-2"><Repeat className="w-4 h-4 text-blue-500" /> สถิติการบันทึกกิจกรรมซ้ำ</h3>
              <div className="space-y-4">
                <div className="flex items-center justify-between p-4 bg-blue-50 rounded-lg border border-blue-200">
                  <div><p className="text-sm text-blue-800 font-medium">ผู้รับบริการที่บันทึกกิจกรรม</p><p className="text-xs text-blue-600">มีอย่างน้อย 1 ครั้งในเดือนนี้</p></div>
                  <p className="text-3xl font-bold text-blue-700">{stats.active_recorders.toLocaleString()}</p>
                </div>
                <div className="flex items-center justify-between p-4 bg-purple-50 rounded-lg border border-purple-200">
                  <div><p className="text-sm text-purple-800 font-medium">ผู้รับบริการที่บันทึกซ้ำ</p><p className="text-xs text-purple-600">มีความสม่ำเสมอ (&gt;1 ครั้ง)</p></div>
                  <p className="text-3xl font-bold text-purple-700">{stats.repeat_recorders.toLocaleString()}</p>
                </div>
                {stats.active_recorders > 0 && (
                  <div className="mt-2">
                    <div className="flex justify-between text-xs text-gray-600 mb-1"><span>อัตราความสม่ำเสมอ</span><span>{Math.round((stats.repeat_recorders / stats.active_recorders) * 100)}%</span></div>
                    <div className="w-full bg-gray-200 rounded-full h-2.5"><div className="bg-purple-500 h-2.5 rounded-full transition-all" style={{ width: `${(stats.repeat_recorders / stats.active_recorders) * 100}%` }}></div></div>
                  </div>
                )}
              </div>
            </div>
            <div className="bg-white rounded-xl shadow-sm border p-6">
              <h3 className="text-md font-bold text-gray-800 mb-4 flex items-center gap-2"><HelpCircle className="w-4 h-4 text-orange-500" /> สรุปเหตุผลจากการติดตาม</h3>
              <div className="space-y-3">
                <div className="flex items-center justify-between p-3 bg-red-50 rounded-lg border border-red-200">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 bg-red-100 rounded-full flex items-center justify-center"><AlertTriangle className="w-4 h-4 text-red-600" /></div>
                    <div><p className="text-sm font-semibold text-red-800">พบอุปสรรค / ความกังวล</p><p className="text-xs text-red-600">adaptation_summary = 'obstacles'</p></div>
                  </div>
                  <span className="text-xl font-bold text-red-700">{stats.obstacles_count.toLocaleString()}</span>
                </div>
                <div className="flex items-center justify-between p-3 bg-green-50 rounded-lg border border-green-200">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 bg-green-100 rounded-full flex items-center justify-center"><TrendingUp className="w-4 h-4 text-green-600" /></div>
                    <div><p className="text-sm font-semibold text-green-800">พบโอกาส / ความก้าวหน้า</p><p className="text-xs text-green-600">adaptation_summary = 'opportunities'</p></div>
                  </div>
                  <span className="text-xl font-bold text-green-700">{stats.opportunities_count.toLocaleString()}</span>
                </div>
                <div className="flex items-center justify-between p-3 bg-gray-50 rounded-lg border border-gray-200">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 bg-gray-100 rounded-full flex items-center justify-center"><HelpCircle className="w-4 h-4 text-gray-600" /></div>
                    <div><p className="text-sm font-semibold text-gray-800">อื่นๆ</p><p className="text-xs text-gray-600">adaptation_summary = 'other'</p></div>
                  </div>
                  <span className="text-xl font-bold text-gray-700">{stats.other_count.toLocaleString()}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}