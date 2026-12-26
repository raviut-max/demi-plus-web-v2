// app/admin/patients/[id]/weekly-summary/page.tsx
// ✅ v10 — 26 ธ.ค. 2569: สัปดาห์ที่ไม่มีเป้าหมาย → คิด % จาก "รอบสัปดาห์" (วันที่บันทึก ÷ 7)
//    - แสดงป้ายเหลืองชัดๆ: "ยังไม่ได้กำหนดเป้าหมาย — คิดจากรอบสัปดาห์ X/7 วัน (Y%)"
//    - แถบความคืบหน้าสีเหลืองเมื่อคิดแบบรอบสัปดาห์ (แยกจากแบบเทียบเป้า)
//    - รายกิจกรรมกรณีไม่มีเป้า: chip แสดง "N/7 วัน" + % เทียบ 7 วัน
//    - คง v9 ครบ: target_days จริง, แบ่งรอบตามช่วงเวลา, legend, แยกหมวดหมู่
'use client';
import { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { checkSession, isSuperAdmin, getAccessibleHospitalIds } from '@/lib/supabase/queries';
import { supabase } from '@/lib/supabase/client';
import {
  ArrowLeft, Loader2, AlertCircle, Calendar, TrendingUp,
  Utensils, Dumbbell, Activity, Moon, Target, Flag
} from 'lucide-react';

// ============================================================
// 🧰 Helpers
// ============================================================
const formatThaiDate = (d: string | null | undefined) => {
  if (!d) return '-';
  const date = new Date(d);
  if (isNaN(date.getTime())) return '-';
  const m = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
  return `${date.getDate()} ${m[date.getMonth()]} ${date.getFullYear() + 543}`;
};
const addDays = (dateStr: string, n: number) => {
  const d = new Date(dateStr);
  d.setDate(d.getDate() + n);
  return d.toISOString().split('T')[0];
};
// สัปดาห์เริ่ม "อาทิตย์" (getDay()=0) → คืนวันอาทิตย์ของสัปดาห์นั้น
const getWeekStart = (dateStr: string) => {
  const d = new Date(dateStr);
  return addDays(dateStr, -d.getDay());
};

const CATEGORY_META: Record<string, { label: string; icon: any; color: string; bg: string }> = {
  food:        { label: '🍚 อาหาร', icon: Utensils, color: 'text-orange-700', bg: 'bg-orange-50 border-orange-200' },
  exercise:    { label: '🏃 ออกกำลังกาย', icon: Dumbbell, color: 'text-green-700', bg: 'bg-green-50 border-green-200' },
  measurement: { label: '📊 วัดและบันทึก', icon: Activity, color: 'text-blue-700', bg: 'bg-blue-50 border-blue-200' },
  rest:        { label: '🌙 พักผ่อน', icon: Moon, color: 'text-violet-700', bg: 'bg-violet-50 border-violet-200' },
};

interface ActivityEntry {
  actId: string;
  name: string;
  count: number;
  target: number | null;  // null = ไม่มีรอบเป้าหมายในช่วงนั้น, 0 = ตั้งไว้ "ยังจะไม่ทำ"
  pct: number | null;     // null = วัดเทียบเป้าไม่ได้
}
interface RoundInfo {
  roundNumber: number;
  startDate: string;
  endDate: string | null; // null = ยังไม่สิ้นสุด (รอบปัจจุบัน)
  goalMap: Record<string, number>; // activity_id → target_days
  status: string;
}
interface WeeklyStats {
  weekStart: string;
  weekEnd: string;
  daysRecorded: number;
  targetActivities: number;
  recordedActivities: number;
  completionRate: number | null;
  rateBasis: 'goal' | 'week'; // ✅ v10: 'goal' = เทียบเป้าหมายรอบ, 'week' = เทียบ 7 วัน (ไม่มีเป้า)
  activityByCategory: Record<string, ActivityEntry[]>;
  matchedRound: RoundInfo | null;
}

// ============================================================
// 🖥️ WeeklySummaryContent
// ============================================================
function WeeklySummaryContent() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const patientId = params.id as string;
  const fromParam = searchParams.get('from');

  const [user, setUser] = useState<any>(null);
  const [patient, setPatient] = useState<any>(null);
  const [records, setRecords] = useState<any[]>([]);
  const [activities, setActivities] = useState<any[]>([]);
  const [rounds, setRounds] = useState<RoundInfo[]>([]);
  const [weeklyStats, setWeeklyStats] = useState<WeeklyStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorDetail, setErrorDetail] = useState('');

  useEffect(() => {
    const userData = checkSession();
    if (!userData) { router.push('/admin/login'); return; }
    if (!['admin', 'doctor', 'helper', 'osm'].includes(userData.role)) {
      alert('ไม่มีสิทธิ์เข้าถึง'); router.push('/admin/login'); return;
    }
    setUser(userData);
  }, [router]);

  const loadData = useCallback(async () => {
    if (!user || !patientId) return;
    setLoading(true);
    try {
      // 1. ผู้รับบริการ
      const { data: prof, error: e1 } = await supabase
        .from('profiles').select('*').eq('id', patientId).maybeSingle();
      if (e1) throw new Error('profiles: ' + e1.message);
      if (!prof) {
        setErrorDetail(`ไม่พบผู้รับบริการ id: ${patientId}`);
        setLoading(false);
        return;
      }
      if (!isSuperAdmin(user)) {
        const ids = await getAccessibleHospitalIds(user.id);
        if (prof.hospital_id && !ids.includes(prof.hospital_id)) {
          setErrorDetail('ไม่มีสิทธิ์เข้าถึงผู้รับบริการในโรงพยาบาลนี้');
          setLoading(false);
          return;
        }
      }
      setPatient(prof);

      // 2. กิจกรรมตามระดับความพร้อม
      const pamLevel = prof.pam_level || 'L2';
      const { data: actsData } = await supabase
        .from('activities')
        .select('id, activity_code, activity_name_th, activity_type')
        .or(`pam_level.eq.${pamLevel},pam_level.eq.ALL`)
        .eq('is_active', true);
      setActivities(actsData || []);

      // 3. ดึง goals ทุก round — ใช้คอลัมน์จริง target_days
      const { data: goalsData, error: eGoals } = await supabase
        .from('goals')
        .select('id, activity_id, target_days, round_number, status, created_at')
        .eq('user_id', patientId)
        .eq('goal_type', 'weekly_activity')
        .order('round_number', { ascending: true })
        .order('created_at', { ascending: true });
      if (eGoals) {
        console.warn('⚠️ [weekly] goals error:', eGoals.message);
        setRounds([]);
      } else {
        console.log('📥 [weekly] goals:', goalsData?.length ?? 0, 'รายการ');
        setRounds(buildRounds(goalsData || []));
      }

      // 4. โหลด records 365 วันผ่าน API route (ข้าม RLS)
      const startDate = addDays(new Date().toISOString().split('T')[0], -365);
      const res = await fetch(
        `/api/admin/oneday-records?patientId=${patientId}&startDate=${startDate}&userId=${user.id}`
      );
      const data = await res.json();
      console.log('📥 [weekly] API records:', data.records?.length ?? 0, 'แถว');
      if (!res.ok || !data.success) {
        setErrorDetail('โหลดข้อมูลไม่สำเร็จ: ' + (data.error || ''));
        setRecords([]);
      } else {
        setRecords(data.records || []);
        setWeeklyStats(calculateWeekly(data.records || [], actsData || [], buildRounds(goalsData || [])));
      }
      setErrorDetail('');
    } catch (e: any) {
      console.error('❌ [WeeklySummary]', e);
      setErrorDetail(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }, [user, patientId]);

  useEffect(() => { loadData(); }, [loadData]);

  // ============================================================
  // 📊 จัดกลุ่ม goals ตาม round + ช่วงเวลาของแต่ละ round
  // ============================================================
  const buildRounds = (goalsList: any[]): RoundInfo[] => {
    if (goalsList.length === 0) return [];
    const roundMap = new Map<number, any[]>();
    goalsList.forEach(g => {
      const rn = g.round_number || 1;
      if (!roundMap.has(rn)) roundMap.set(rn, []);
      roundMap.get(rn)!.push(g);
    });
    const rounds: RoundInfo[] = [];
    const sortedRoundNumbers = [...roundMap.keys()].sort((a, b) => a - b);
    sortedRoundNumbers.forEach((rn, idx) => {
      const goals = roundMap.get(rn)!;
      const startDate = goals[0].created_at?.split('T')[0] || '';
      let endDate: string | null = null;
      if (idx < sortedRoundNumbers.length - 1) {
        const nextRoundGoals = roundMap.get(sortedRoundNumbers[idx + 1])!;
        const nextStartDate = nextRoundGoals[0].created_at?.split('T')[0];
        if (nextStartDate) {
          endDate = addDays(nextStartDate, -1);
        }
      }
      const goalMap: Record<string, number> = {};
      goals.forEach(g => {
        if (g.activity_id && g.target_days !== null && g.target_days !== undefined) {
          goalMap[g.activity_id] = Number(g.target_days) || 0;
        }
      });
      rounds.push({
        roundNumber: rn,
        startDate,
        endDate,
        goalMap,
        status: goals[0].status || 'active',
      });
    });
    console.log('🎯 [weekly] rounds (target_days):', rounds);
    return rounds;
  };

  // ============================================================
  // 📊 ✅ v10: รายสัปดาห์ — มีเป้าเทียบเป้า / ไม่มีเป้าเทียบ 7 วัน (ระบุชัด)
  // ============================================================
  const calculateWeekly = (recs: any[], acts: any[], roundsList: RoundInfo[]): WeeklyStats[] => {
    if (recs.length === 0 || acts.length === 0) return [];
    const actMap: Record<string, { name: string; type: string }> = {};
    acts.forEach(a => { actMap[a.id] = { name: a.activity_name_th, type: a.activity_type || 'other' }; });

    const dates = recs.map(r => r.record_date).filter(Boolean);
    const oldest = dates.reduce((min, d) => (d < min ? d : min), dates[0]);
    const today = new Date().toISOString().split('T')[0];

    const stats: WeeklyStats[] = [];
    let weekStart = getWeekStart(oldest);

    while (weekStart <= today) {
      const weekEnd = addDays(weekStart, 6);
      const weekRecords = recs.filter(r => r.record_date >= weekStart && r.record_date <= weekEnd);
      const uniqueDays = new Set(weekRecords.map(r => r.record_date)).size;

      // หา round ที่ครอบคลุมสัปดาห์นี้
      const matchedRound = roundsList.find(r => {
        if (r.endDate) return weekStart >= r.startDate && weekStart <= r.endDate;
        return weekStart >= r.startDate; // round สุดท้าย (ปัจจุบัน) เปิดจนถึงวันนี้
      }) || null;

      const goalMap = matchedRound?.goalMap || null;
      // เป้าหมายรวม = ผลรวม target_days ของกิจกรรมทั้งหมดในรอบ (0 = ไม่นับ)
      const weeklyTarget = goalMap
        ? acts.reduce((s, a) => s + (goalMap[a.id] ?? 0), 0)
        : 0;

      const recorded = weekRecords.length;

      // ✅ v10: มีเป้าใช้ได้ → เทียบเป้า / ไม่มีเป้า (หรือเป้า 0 ทั้งหมด) → เทียบ 7 วัน
      const hasGoalTarget = goalMap !== null && weeklyTarget > 0;
      const completionRate = hasGoalTarget
        ? Math.round((recorded / weeklyTarget) * 100)
        : Math.round((uniqueDays / 7) * 100);
      const rateBasis: 'goal' | 'week' = hasGoalTarget ? 'goal' : 'week';

      // รายกิจกรรม + หมวดหมู่
      const activityCounts: Record<string, number> = {};
      weekRecords.forEach(r => {
        activityCounts[r.activity_id] = (activityCounts[r.activity_id] || 0) + 1;
      });
      const activityByCategory: Record<string, ActivityEntry[]> = {};
      Object.entries(activityCounts).forEach(([actId, count]) => {
        const info = actMap[actId];
        const type = info?.type || 'other';
        if (!activityByCategory[type]) activityByCategory[type] = [];
        const target = goalMap ? (goalMap[actId] ?? 0) : null;
        // ✅ v10: ไม่มีเป้า → % เทียบ 7 วัน · มีเป้า → % เทียบ target (เป้า 0 = ไม่วัด)
        const pct = hasGoalTarget
          ? (target != null && target > 0 ? Math.round((count / target) * 100) : null)
          : Math.round((count / 7) * 100);
        activityByCategory[type].push({ actId, name: info?.name || '-', count, target, pct });
      });
      Object.values(activityByCategory).forEach(list => list.sort((a, b) => b.count - a.count));

      stats.push({
        weekStart,
        weekEnd,
        daysRecorded: uniqueDays,
        targetActivities: weeklyTarget,
        recordedActivities: recorded,
        completionRate,
        rateBasis,
        activityByCategory,
        matchedRound,
      });

      weekStart = addDays(weekStart, 7);
    }
    return stats;
  };

  const handleBack = () => {
    if (fromParam === 'care-pathway') {
      router.push(`/admin/patients/${patientId}/care-pathway`);
    } else {
      router.push(`/admin/patients/${patientId}`);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <Loader2 className="w-12 h-12 animate-spin text-blue-500" />
      </div>
    );
  }

  if (errorDetail || !patient) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center max-w-md p-6 bg-white rounded-xl shadow">
          <AlertCircle className="w-12 h-12 mx-auto mb-4 text-red-400" />
          <h2 className="text-lg font-bold text-gray-800 mb-2">เกิดข้อผิดพลาด</h2>
          <p className="text-sm text-red-600 mb-4">{errorDetail || 'ไม่พบข้อมูล'}</p>
          <button onClick={handleBack} className="px-4 py-2 bg-blue-500 text-white rounded-lg">กลับ</button>
        </div>
      </div>
    );
  }

  const totalDays = weeklyStats.reduce((s, w) => s + w.daysRecorded, 0);
  const totalRecorded = weeklyStats.reduce((s, w) => s + w.recordedActivities, 0);
  const totalTarget = weeklyStats.reduce((s, w) => s + w.targetActivities, 0);
  const overallRate = totalTarget > 0 ? Math.round((totalRecorded / totalTarget) * 100) : null;

  const rateColor = (r: number | null) =>
    r == null ? 'text-gray-400' :
    r >= 80 ? 'text-green-600' : r >= 50 ? 'text-yellow-600' : r >= 20 ? 'text-orange-600' : 'text-red-600';
  const rateBg = (r: number | null) =>
    r == null ? 'bg-gray-100 text-gray-500' :
    r >= 80 ? 'bg-green-100 text-green-700' :
    r >= 50 ? 'bg-yellow-100 text-yellow-700' :
    r >= 20 ? 'bg-orange-100 text-orange-700' : 'bg-red-100 text-red-700';
  const barColor = (r: number | null) =>
    r == null ? 'bg-gray-300' :
    r >= 80 ? 'bg-green-500' : r >= 50 ? 'bg-yellow-500' : r >= 20 ? 'bg-orange-500' : 'bg-red-400';
  const barWidth = (r: number | null) => (r == null ? 0 : Math.min(100, r));

  const CATEGORY_ORDER = ['food', 'exercise', 'measurement', 'rest'];

  return (
    <div className="min-h-screen bg-gray-50 pb-16">
      {/* Header */}
      <div className="bg-white shadow-sm border-b sticky top-0 z-30">
        <div className="max-w-4xl mx-auto px-4 py-4">
          <button onClick={handleBack} className="flex items-center gap-2 text-gray-600 hover:text-gray-800 mb-2">
            <ArrowLeft className="w-4 h-4" />
            {fromParam === 'care-pathway' ? 'กลับ Care Pathway' : 'กลับหน้าผู้รับบริการ'}
          </button>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-gradient-to-br from-purple-400 to-pink-500 rounded-full flex items-center justify-center">
              <TrendingUp className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-gray-800">สรุปชีวิตในสัปดาห์</h1>
              <p className="text-xs text-gray-500">
                {patient.first_name} {patient.last_name} | ระดับความพร้อม: {patient.pam_level || 'L2'}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 py-6 space-y-6">
        {/* สรุปรวม */}
        <div className="bg-white rounded-xl shadow-sm border p-6">
          <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
            <Calendar className="w-5 h-5 text-purple-600" />
            ภาพรวมทั้งหมด ({weeklyStats.length} สัปดาห์)
          </h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="bg-purple-50 rounded-lg p-4 border border-purple-200">
              <p className="text-xs text-purple-600 mb-1">จำนวนสัปดาห์</p>
              <p className="text-2xl font-bold text-purple-800">{weeklyStats.length} สัปดาห์</p>
            </div>
            <div className="bg-blue-50 rounded-lg p-4 border border-blue-200">
              <p className="text-xs text-blue-600 mb-1">วันที่บันทึก</p>
              <p className="text-2xl font-bold text-blue-800">{totalDays} วัน</p>
            </div>
            <div className="bg-green-50 rounded-lg p-4 border border-green-200">
              <p className="text-xs text-green-600 mb-1">ทำจริง / เป้าหมาย</p>
              <p className="text-2xl font-bold text-green-800">
                {totalRecorded} <span className="text-sm font-medium">/ {totalTarget} ครั้ง</span>
              </p>
            </div>
            <div className="bg-orange-50 rounded-lg p-4 border border-orange-200">
              <p className="text-xs text-orange-600 mb-1">อัตราสำเร็จจริง (เทียบเป้า)</p>
              <p className={`text-2xl font-bold ${rateColor(overallRate)}`}>
                {overallRate == null ? '—' : `${overallRate}%`}
              </p>
            </div>
          </div>
          <div className="mt-4">
            <div className="flex justify-between text-xs text-gray-500 mb-1">
              <span>ความสม่ำเสมอโดยรวม</span>
              <span>{totalRecorded}/{totalTarget} ครั้ง</span>
            </div>
            <div className="w-full bg-gray-200 rounded-full h-3">
              <div className={`h-3 rounded-full transition-all ${barColor(overallRate)}`} style={{ width: `${barWidth(overallRate)}%` }}></div>
            </div>
          </div>
          <p className="text-[11px] text-gray-400 mt-2">
            💡 เป้าหมาย = ผลรวม "วัน/สัปดาห์" ที่ตั้งไว้จริงในรอบที่ครอบคลุม (0 วัน = ไม่นับ) ·
            สัปดาห์ใด<strong className="text-amber-600">ยังไม่ได้กำหนดเป้าหมาย</strong> → ระบบคิด % จาก<strong className="text-amber-600">รอบสัปดาห์ (วันที่บันทึก ÷ 7)</strong>แทน พร้อมป้ายเตือนสีเหลือง
          </p>
        </div>

        {/* ช่วงเวลาของแต่ละ round (legend) */}
        {rounds.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm border p-5">
            <h3 className="text-sm font-bold text-gray-700 mb-3 flex items-center gap-2">
              <Flag className="w-4 h-4 text-purple-600" />
              ช่วงเวลาของเป้าหมาย ({rounds.length} รอบ)
            </h3>
            <div className="flex flex-wrap gap-2">
              {rounds.map(r => {
                const roundTarget = Object.values(r.goalMap).reduce((s, v) => s + v, 0);
                return (
                  <div key={r.roundNumber} className={`px-3 py-2 rounded-lg border text-xs ${
                    r.status === 'active' ? 'bg-green-50 border-green-200' : 'bg-gray-50 border-gray-200'
                  }`}>
                    <span className="font-bold text-gray-800">รอบ {r.roundNumber}</span>
                    <span className="text-gray-500 mx-1">·</span>
                    <span className="text-gray-600">{formatThaiDate(r.startDate)}{r.endDate ? ` — ${formatThaiDate(r.endDate)}` : ' — ปัจจุบัน'}</span>
                    <span className="ml-1 text-purple-700 font-semibold">เป้า {roundTarget} ครั้ง/สัปดาห์</span>
                    {r.status === 'active' && <span className="ml-1 text-green-600 font-semibold">(ปัจจุบัน)</span>}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* การ์ดรายสัปดาห์ + แยกหมวดหมู่ */}
        {weeklyStats.length > 0 ? (
          <div className="space-y-4">
            <h2 className="text-lg font-bold text-gray-800">พัฒนาการรายสัปดาห์ (สัปดาห์ = อา.–ส.)</h2>
            {weeklyStats.map((stat, i) => {
              const isCurrent = stat.weekEnd >= new Date().toISOString().split('T')[0];
              const flatEntries = Object.values(stat.activityByCategory).flat();
              return (
                <div key={stat.weekStart} className={`bg-white rounded-xl shadow-sm border-2 p-5 ${
                  stat.recordedActivities > 0 ? 'border-purple-200' : 'border-gray-200 opacity-70'
                }`}>
                  {/* Header สัปดาห์ */}
                  <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
                    <div>
                      <h3 className="font-bold text-gray-800">
                        สัปดาห์ที่ {i + 1} {isCurrent && <span className="text-xs text-blue-600 font-normal">(สัปดาห์นี้)</span>}
                      </h3>
                      <p className="text-xs text-gray-500">
                        📅 {formatThaiDate(stat.weekStart)} — {formatThaiDate(stat.weekEnd)}
                      </p>
                      {/* ✅ v10: ระบุแหล่งที่มาของ % ชัดเจน */}
                      {stat.matchedRound ? (
                        stat.rateBasis === 'week' ? (
                          <p className="text-xs text-amber-600 mt-1 flex items-center gap-1 font-semibold">
                            <Flag className="w-3 h-3" />
                            รอบ {stat.matchedRound.roundNumber} ตั้งเป้า 0 วันทั้งหมด → % ด้านล่างคิดจากรอบสัปดาห์ ({stat.daysRecorded}/7 วัน)
                          </p>
                        ) : (
                          <p className="text-xs text-purple-600 mt-1 flex items-center gap-1">
                            <Flag className="w-3 h-3" />
                            ใช้เป้าหมายของ <span className="font-bold">รอบ {stat.matchedRound.roundNumber}</span>
                            ({formatThaiDate(stat.matchedRound.startDate)}{stat.matchedRound.endDate ? ` — ${formatThaiDate(stat.matchedRound.endDate)}` : ' — ปัจจุบัน'})
                          </p>
                        )
                      ) : (
                        <p className="text-xs text-amber-600 mt-1 italic font-semibold">
                          ⚠️ ยังไม่ได้กำหนดเป้าหมายในช่วงนี้ → % ด้านล่างคิดจากรอบสัปดาห์ (บันทึก {stat.daysRecorded}/7 วัน)
                        </p>
                      )}
                    </div>
                    <div className="flex gap-2 flex-wrap">
                      <span className="px-3 py-1 bg-blue-100 text-blue-700 rounded-full text-xs font-bold">
                        🗓 บันทึก {stat.daysRecorded}/7 วัน
                      </span>
                      {stat.rateBasis === 'week' ? (
                        <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300">
                          ⚠️ ยังไม่ได้กำหนดเป้าหมาย — คิดจากรอบสัปดาห์ {stat.daysRecorded}/7 วัน ({stat.completionRate}%)
                        </span>
                      ) : (
                        <span className={`px-3 py-1 rounded-full text-xs font-bold ${rateBg(stat.completionRate)}`}>
                          ✅ ทำจริง {stat.recordedActivities}/{stat.targetActivities} ครั้ง ({stat.completionRate}%)
                        </span>
                      )}
                    </div>
                  </div>

                  {/* แถบความคืบหน้า — สีเหลืองเมื่อคิดแบบรอบสัปดาห์ */}
                  <div className="w-full bg-gray-200 rounded-full h-2.5 mb-4">
                    <div
                      className={`h-2.5 rounded-full transition-all ${stat.rateBasis === 'week' ? 'bg-amber-400' : barColor(stat.completionRate)}`}
                      style={{ width: `${barWidth(stat.completionRate)}%` }}
                    ></div>
                  </div>

                  {/* รายกิจกรรมแยกหมวดหมู่ */}
                  {flatEntries.length > 0 ? (
                    <div>
                      <h4 className="text-sm font-semibold text-gray-700 mb-2 flex items-center gap-2">
                        <Target className="w-4 h-4 text-purple-600" />
                        รายกิจกรรมที่ทำในสัปดาห์นี้ {stat.rateBasis === 'week' ? '(เทียบรอบสัปดาห์ 7 วัน)' : '(เทียบกับเป้าหมายของรอบ)'}
                      </h4>
                      {CATEGORY_ORDER.map(catType => {
                        const entries = stat.activityByCategory[catType] || [];
                        if (entries.length === 0) return null;
                        const meta = CATEGORY_META[catType];
                        const Icon = meta.icon;
                        return (
                          <div key={catType} className={`rounded-lg border-2 ${meta.bg} p-4 mb-3`}>
                            <h5 className={`font-bold mb-2 flex items-center gap-2 ${meta.color}`}>
                              <Icon className="w-4 h-4" />
                              {meta.label}
                              <span className="text-xs font-normal text-gray-500">({entries.length} กิจกรรม)</span>
                            </h5>
                            <div className="space-y-1.5">
                              {entries.map(({ actId, name, count, target, pct }) => (
                                <div key={actId} className="flex items-center gap-3 p-2 bg-white/70 rounded-lg">
                                  <span className="text-sm font-medium text-gray-800 flex-1">{name}</span>
                                  <span className="text-xs font-bold text-blue-700 bg-blue-100 px-2 py-0.5 rounded-full">
                                    {stat.rateBasis === 'week'
                                      ? (target != null && target > 0 ? `${count}/${target} ครั้ง` : `${count}/7 วัน`)
                                      : (target == null ? `${count} ครั้ง` :
                                         target === 0 ? `${count} ครั้ง (เป้า 0 วัน)` :
                                         `${count}/${target} ครั้ง`)}
                                  </span>
                                  <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                                    stat.rateBasis === 'week' ? 'bg-amber-100 text-amber-800' : rateBg(pct)
                                  }`}>
                                    {pct == null ? '—' : `${pct}%`}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-sm text-gray-400 italic">— ไม่มีการบันทึกกิจกรรมในสัปดาห์นี้ —</p>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="text-center py-12 bg-white rounded-xl border border-dashed">
            <AlertCircle className="w-12 h-12 mx-auto mb-3 text-gray-300" />
            <p className="text-gray-500">ยังไม่มีข้อมูลการบันทึกกิจกรรม</p>
          </div>
        )}

        {/* ปุ่มดูรายวัน */}
        <div className="flex justify-center">
          <button
            onClick={() => router.push(`/admin/patients/${patientId}/oneday?from=care-pathway`)}
            className="px-6 py-3 bg-gradient-to-r from-blue-500 to-cyan-500 text-white rounded-lg hover:from-blue-600 hover:to-cyan-600 transition-all flex items-center gap-2 shadow-lg"
          >
            <Calendar className="w-5 h-5" />
            ดูย้อนหลังรายวัน
          </button>
        </div>
      </div>
    </div>
  );
}

export default function WeeklySummaryPage() {
  return <WeeklySummaryContent />;
}