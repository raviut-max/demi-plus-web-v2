// app/admin/patients/[id]/weekly-summary/page.tsx
// ✅ v4 — 25 ธ.ค. 2569: แสดงรายกิจกรรม + จำนวนครั้งที่ทำในสัปดาห์
//    - เพิ่ม activityCounts: Record<string, number> นับจำนวนครั้งแต่ละกิจกรรม
//    - แสดงตารางรายกิจกรรม: ชื่อ | จำนวนครั้ง | % ของวันที่บันทึก
//    - เปลี่ยนจาก success rate 100% → แสดงความถี่จริง (เช่น "ควบคุมคาร์บ 6/7 วัน")
'use client';
import { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { checkSession, isSuperAdmin, getAccessibleHospitalIds } from '@/lib/supabase/queries';
import { supabase } from '@/lib/supabase/client';
import {
  ArrowLeft, Loader2, AlertCircle, Calendar, TrendingUp, CheckCircle2,
  Utensils, Dumbbell, Activity, Moon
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

interface WeeklyStats {
  weekStart: string;
  weekEnd: string;
  daysRecorded: number;
  totalActivities: number;
  completedActivities: number;
  successRate: number;
  doneActivityNames: string[];
  activityCounts: Record<string, number>; // ✅ v4: จำนวนครั้งแต่ละกิจกรรม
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

      // 2. กิจกรรม (สำหรับ map id → ชื่อ)
      const pamLevel = prof.pam_level || 'L2';
      const { data: actsData } = await supabase
        .from('activities')
        .select('id, activity_code, activity_name_th, activity_type')
        .or(`pam_level.eq.${pamLevel},pam_level.eq.ALL`)
        .eq('is_active', true);
      setActivities(actsData || []);

      // 3. โหลด records 365 วันผ่าน API route (ข้าม RLS)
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
        setWeeklyStats(calculateWeekly(data.records || [], actsData || []));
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
  // 📊 จัดกลุ่มเป็นสัปดาห์ (อาทิตย์–เสาร์) + นับรายกิจกรรม
  // ============================================================
  const calculateWeekly = (recs: any[], acts: any[]): WeeklyStats[] => {
    if (recs.length === 0) return [];

    const actNameMap: Record<string, string> = {};
    acts.forEach(a => { actNameMap[a.id] = a.activity_name_th; });

    const dates = recs.map(r => r.record_date).filter(Boolean);
    const oldest = dates.reduce((min, d) => (d < min ? d : min), dates[0]);
    const today = new Date().toISOString().split('T')[0];

    const stats: WeeklyStats[] = [];
    let weekStart = getWeekStart(oldest);

    while (weekStart <= today) {
      const weekEnd = addDays(weekStart, 6);
      const weekRecords = recs.filter(r => r.record_date >= weekStart && r.record_date <= weekEnd);
      const uniqueDays = new Set(weekRecords.map(r => r.record_date)).size;
      const completed = weekRecords.filter(r => r.is_completed);
      const total = weekRecords.length;

      // ✅ v4: นับจำนวนครั้งแต่ละกิจกรรมในสัปดาห์นี้
      const activityCounts: Record<string, number> = {};
      completed.forEach(r => {
        activityCounts[r.activity_id] = (activityCounts[r.activity_id] || 0) + 1;
      });

      stats.push({
        weekStart,
        weekEnd,
        daysRecorded: uniqueDays,
        totalActivities: total,
        completedActivities: completed.length,
        successRate: total > 0 ? Math.round((completed.length / total) * 100) : 0,
        doneActivityNames: [...new Set(completed.map(r => actNameMap[r.activity_id] || '-'))],
        activityCounts, // ✅ v4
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
  const totalDone = weeklyStats.reduce((s, w) => s + w.completedActivities, 0);
  const totalAll = weeklyStats.reduce((s, w) => s + w.totalActivities, 0);
  const avgRate = totalAll > 0 ? Math.round((totalDone / totalAll) * 100) : 0;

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
              <p className="text-xs text-blue-600 mb-1">วันที่บันทึกทั้งหมด</p>
              <p className="text-2xl font-bold text-blue-800">{totalDays} วัน</p>
            </div>
            <div className="bg-green-50 rounded-lg p-4 border border-green-200">
              <p className="text-xs text-green-600 mb-1">กิจกรรมที่ทำสำเร็จ</p>
              <p className="text-2xl font-bold text-green-800">{totalDone} รายการ</p>
            </div>
            <div className="bg-orange-50 rounded-lg p-4 border border-orange-200">
              <p className="text-xs text-orange-600 mb-1">อัตราสำเร็จเฉลี่ย</p>
              <p className="text-2xl font-bold text-orange-800">{avgRate}%</p>
            </div>
          </div>
        </div>

        {/* ✅ การ์ดรายสัปดาห์ + ตารางรายกิจกรรม */}
        {weeklyStats.length > 0 ? (
          <div className="space-y-4">
            <h2 className="text-lg font-bold text-gray-800">พัฒนาการรายสัปดาห์ (สัปดาห์ = อา.–ส.)</h2>
            {weeklyStats.map((stat, i) => {
              const isCurrent = stat.weekEnd >= new Date().toISOString().split('T')[0];
              // ✅ v4: ดึงรายกิจกรรม + จำนวนครั้ง
              const activityEntries = Object.entries(stat.activityCounts)
                .map(([actId, count]) => ({
                  actId,
                  name: activities.find(a => a.id === actId)?.activity_name_th || '-',
                  count,
                  pct: stat.daysRecorded > 0 ? Math.round((count / stat.daysRecorded) * 100) : 0,
                }))
                .sort((a, b) => b.count - a.count); // เรียงจากมาก → น้อย

              return (
                <div key={stat.weekStart} className={`bg-white rounded-xl shadow-sm border-2 p-5 ${
                  stat.totalActivities > 0 ? 'border-purple-200' : 'border-gray-200 opacity-70'
                }`}>
                  <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
                    <div>
                      <h3 className="font-bold text-gray-800">
                        สัปดาห์ที่ {i + 1} {isCurrent && <span className="text-xs text-blue-600 font-normal">(สัปดาห์นี้)</span>}
                      </h3>
                      <p className="text-xs text-gray-500">
                        📅 {formatThaiDate(stat.weekStart)} — {formatThaiDate(stat.weekEnd)}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <span className="px-3 py-1 bg-blue-100 text-blue-700 rounded-full text-xs font-bold">
                        🗓 บันทึก {stat.daysRecorded}/7 วัน
                      </span>
                      <span className={`px-3 py-1 rounded-full text-xs font-bold ${
                        stat.successRate >= 80 ? 'bg-green-100 text-green-700' :
                        stat.successRate >= 50 ? 'bg-yellow-100 text-yellow-700' :
                        stat.totalActivities > 0 ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-400'
                      }`}>
                        ✅ ทำสำเร็จ {stat.completedActivities}/{stat.totalActivities} รายการ
                      </span>
                    </div>
                  </div>

                  {/* ✅ v4: ตารางรายกิจกรรม */}
                  {activityEntries.length > 0 && (
                    <div className="mt-4">
                      <h4 className="text-sm font-semibold text-gray-700 mb-2">📊 รายกิจกรรมที่ทำในสัปดาห์นี้</h4>
                      <div className="space-y-1.5">
                        {activityEntries.map(({ actId, name, count, pct }) => (
                          <div key={actId} className="flex items-center gap-3 p-2 bg-gray-50 rounded-lg">
                            <span className="text-sm font-medium text-gray-800 flex-1">{name}</span>
                            <span className="text-xs font-bold text-blue-700 bg-blue-100 px-2 py-0.5 rounded-full">
                              {count} ครั้ง
                            </span>
                            <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                              pct >= 80 ? 'bg-green-100 text-green-700' :
                              pct >= 50 ? 'bg-yellow-100 text-yellow-700' :
                              pct > 0 ? 'bg-orange-100 text-orange-700' : 'bg-gray-100 text-gray-500'
                            }`}>
                              {pct}%
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {activityEntries.length === 0 && (
                    <p className="text-sm text-gray-400 italic mt-4">— ไม่มีการบันทึกกิจกรรมในสัปดาห์นี้ —</p>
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