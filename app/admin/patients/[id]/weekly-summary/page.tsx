// app/admin/patients/[id]/weekly-summary/page.tsx
// ✅ v2 — 24 ธ.ค. 2569: แสดงทุกสัปดาห์ที่มีข้อมูล (ไม่จำกัด 4 สัปดาห์)
//    - คำนวณสัปดาห์ทั้งหมดจากวันแรกที่มี records ถึงปัจจุบัน
//    - แสดงเรียงจากสัปดาห์ล่าสุด → เก่าสุด
//    - มีกราฟแท่ง + ตารางรายละเอียด
'use client';
import { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase/client';
import { checkSession, isSuperAdmin, getAccessibleHospitalIds } from '@/lib/supabase/queries';
import {
  ArrowLeft, Loader2, AlertCircle, Calendar, TrendingUp, CheckCircle2
} from 'lucide-react';

// ============================================================
// 🧰 Helpers
// ============================================================
const formatThaiDate = (d: string | null | undefined) => {
  if (!d) return '-';
  const date = new Date(d);
  if (isNaN(date.getTime())) return '-';
  const m = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
  const days = ['อา.','จ.','อ.','พ.','พฤ.','ศ.','ส.'];
  return `${days[date.getDay()]} ${date.getDate()} ${m[date.getMonth()]} ${date.getFullYear() + 543}`;
};

const getWeekNumber = (dateStr: string) => {
  const date = new Date(dateStr);
  const startOfYear = new Date(date.getFullYear(), 0, 1);
  const diff = date.getTime() - startOfYear.getTime();
  const oneWeek = 1000 * 60 * 60 * 24 * 7;
  return Math.ceil((diff / oneWeek) + 1);
};

const getWeekRange = (weekNum: number, year: number) => {
  const jan1 = new Date(year, 0, 1);
  const daysOffset = (weekNum - 1) * 7;
  const start = new Date(jan1);
  start.setDate(jan1.getDate() + daysOffset - jan1.getDay());
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return { start: start.toISOString().split('T')[0], end: end.toISOString().split('T')[0] };
};

interface WeeklyStats {
  week: number;
  year: number;
  startDate: string;
  endDate: string;
  daysRecorded: number;
  totalActivities: number;
  completedActivities: number;
  successRate: number;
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
      // 1. โหลดข้อมูลผู้รับบริการ
      const { data: prof, error: e1 } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', patientId)
        .maybeSingle();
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

      // 2. โหลด activities
      const pamLevel = prof.pam_level || 'L2';
      const { data: actsData } = await supabase
        .from('activities')
        .select('id, activity_code, activity_name_th, activity_type')
        .or(`pam_level.eq.${pamLevel},pam_level.eq.ALL`)
        .eq('is_active', true);
      setActivities(actsData || []);

      // 3. ✅ v2: โหลด records ทั้งหมด (ไม่จำกัด 28 วัน)
      const { data: recData } = await supabase
        .from('records')
        .select('id, activity_id, record_date, is_completed, notes')
        .eq('user_id', patientId)
        .order('record_date', { ascending: false });
      setRecords(recData || []);

      // 4. ✅ v2: คำนวณสถิติทุกสัปดาห์ที่มีข้อมูล
      const stats = calculateAllWeeklyStats(recData || [], actsData || []);
      setWeeklyStats(stats);

      setErrorDetail('');
    } catch (e: any) {
      console.error('❌ [WeeklySummary]', e);
      setErrorDetail(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }, [user, patientId]);

  useEffect(() => { loadData(); }, [loadData]);

  // ✅ v2: คำนวณทุกสัปดาห์ที่มีข้อมูล (ไม่จำกัด 4 สัปดาห์)
  const calculateAllWeeklyStats = (records: any[], activities: any[]): WeeklyStats[] => {
    if (records.length === 0) return [];

    // หาวันแรกและวันสุดท้ายที่มี records
    const dates = records.map(r => r.record_date);
    const oldestDate = dates.reduce((min: string, d: string) => d < min ? d : min, dates[0]);
    const newestDate = dates.reduce((max: string, d: string) => d > max ? d : max, dates[0]);

    const oldestWeek = getWeekNumber(oldestDate, new Date(oldestDate).getFullYear());
    const oldestYear = new Date(oldestDate).getFullYear();
    const newestWeek = getWeekNumber(newestDate, new Date(newestDate).getFullYear());
    const newestYear = new Date(newestDate).getFullYear();

    const stats: WeeklyStats[] = [];

    // วนทุกสัปดาห์จาก oldest ถึง newest
    let currentWeek = oldestWeek;
    let currentYear = oldestYear;

    while (currentYear < newestYear || (currentYear === newestYear && currentWeek <= newestWeek)) {
      const { start, end } = getWeekRange(currentWeek, currentYear);

      const weekRecords = records.filter(r => {
        const date = r.record_date;
        return date >= start && date <= end;
      });

      const uniqueDays = new Set(weekRecords.map(r => r.record_date)).size;
      const totalActivities = weekRecords.length;
      const completedActivities = weekRecords.filter(r => r.is_completed).length;
      const successRate = totalActivities > 0 ? Math.round((completedActivities / totalActivities) * 100) : 0;

      stats.push({
        week: currentWeek,
        year: currentYear,
        startDate: start,
        endDate: end,
        daysRecorded: uniqueDays,
        totalActivities,
        completedActivities,
        successRate,
      });

      // เลื่อนไปสัปดาห์ถัดไป
      currentWeek++;
      if (currentWeek > 52) {
        currentWeek = 1;
        currentYear++;
      }
    }

    // เรียงจากสัปดาห์ล่าสุด → เก่าสุด
    return stats.reverse();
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
          <button onClick={handleBack} className="px-4 py-2 bg-blue-500 text-white rounded-lg">
            กลับ
          </button>
        </div>
      </div>
    );
  }

  const maxSuccessRate = Math.max(...weeklyStats.map(s => s.successRate), 100);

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
        {/* สรุปภาพรวม */}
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
              <p className="text-2xl font-bold text-blue-800">
                {weeklyStats.reduce((sum, s) => sum + s.daysRecorded, 0)} วัน
              </p>
            </div>
            <div className="bg-green-50 rounded-lg p-4 border border-green-200">
              <p className="text-xs text-green-600 mb-1">กิจกรรมที่ทำสำเร็จ</p>
              <p className="text-2xl font-bold text-green-800">
                {weeklyStats.reduce((sum, s) => sum + s.completedActivities, 0)} รายการ
              </p>
            </div>
            <div className="bg-orange-50 rounded-lg p-4 border border-orange-200">
              <p className="text-xs text-orange-600 mb-1">อัตราสำเร็จเฉลี่ย</p>
              <p className="text-2xl font-bold text-orange-800">
                {weeklyStats.length > 0
                  ? Math.round(weeklyStats.reduce((sum, s) => sum + s.successRate, 0) / weeklyStats.length)
                  : 0}%
              </p>
            </div>
          </div>
        </div>

        {/* กราฟแท่งแสดงอัตราความสำเร็จรายสัปดาห์ */}
        {weeklyStats.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm border p-6">
            <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-blue-600" />
              แนวโน้มอัตราความสำเร็จ (ทุกสัปดาห์)
            </h2>
            <div className="space-y-4 max-h-96 overflow-y-auto">
              {weeklyStats.map((stat) => (
                <div key={`${stat.year}-W${stat.week}`} className="space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-gray-700">
                      สัปดาห์ {stat.week}/{stat.year}
                    </span>
                    <span className="text-gray-500">
                      {formatThaiDate(stat.startDate)} - {formatThaiDate(stat.endDate)}
                    </span>
                    <span className={`font-bold ${
                      stat.successRate >= 80 ? 'text-green-600' :
                      stat.successRate >= 50 ? 'text-yellow-600' : 'text-red-600'
                    }`}>
                      {stat.successRate}%
                    </span>
                  </div>
                  <div className="w-full bg-gray-200 rounded-full h-3">
                    <div
                      className={`h-3 rounded-full transition-all ${
                        stat.successRate >= 80 ? 'bg-green-500' :
                        stat.successRate >= 50 ? 'bg-yellow-500' : 'bg-red-500'
                      }`}
                      style={{ width: `${(stat.successRate / maxSuccessRate) * 100}%` }}
                    ></div>
                  </div>
                  <div className="flex justify-between text-xs text-gray-500">
                    <span>บันทึก {stat.daysRecorded} วัน</span>
                    <span>{stat.completedActivities}/{stat.totalActivities} กิจกรรม</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ตารางรายละเอียดรายสัปดาห์ */}
        {weeklyStats.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm border overflow-hidden">
            <div className="p-6 border-b border-gray-200">
              <h2 className="text-lg font-bold text-gray-800 flex items-center gap-2">
                <Calendar className="w-5 h-5 text-green-600" />
                รายละเอียดรายสัปดาห์ (ทั้งหมด {weeklyStats.length} สัปดาห์)
              </h2>
            </div>
            <div className="overflow-x-auto max-h-96 overflow-y-auto">
              <table className="w-full">
                <thead className="bg-gray-50 border-b border-gray-200 sticky top-0">
                  <tr>
                    <th className="px-4 py-3 text-left text-sm font-semibold text-gray-700">สัปดาห์</th>
                    <th className="px-4 py-3 text-left text-sm font-semibold text-gray-700">ช่วงวันที่</th>
                    <th className="px-4 py-3 text-center text-sm font-semibold text-gray-700">วันที่บันทึก</th>
                    <th className="px-4 py-3 text-center text-sm font-semibold text-gray-700">กิจกรรมทั้งหมด</th>
                    <th className="px-4 py-3 text-center text-sm font-semibold text-gray-700">ทำสำเร็จ</th>
                    <th className="px-4 py-3 text-center text-sm font-semibold text-gray-700">อัตราสำเร็จ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {weeklyStats.map((stat) => (
                    <tr key={`${stat.year}-W${stat.week}`} className="hover:bg-gray-50">
                      <td className="px-4 py-3 text-sm font-medium text-gray-800">
                        สัปดาห์ {stat.week}
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-600">
                        {formatThaiDate(stat.startDate)} - {formatThaiDate(stat.endDate)}
                      </td>
                      <td className="px-4 py-3 text-sm text-center">
                        <span className="px-2 py-1 bg-blue-100 text-blue-700 rounded-full text-xs font-bold">
                          {stat.daysRecorded} วัน
                        </span>
                      </td>
                      <td className="px-4 py-3 text-sm text-center text-gray-700">
                        {stat.totalActivities}
                      </td>
                      <td className="px-4 py-3 text-sm text-center">
                        <span className="flex items-center justify-center gap-1">
                          <CheckCircle2 className="w-4 h-4 text-green-500" />
                          {stat.completedActivities}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-sm text-center">
                        <span className={`px-2 py-1 rounded-full text-xs font-bold ${
                          stat.successRate >= 80 ? 'bg-green-100 text-green-700' :
                          stat.successRate >= 50 ? 'bg-yellow-100 text-yellow-700' :
                          'bg-red-100 text-red-700'
                        }`}>
                          {stat.successRate}%
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ไม่มีข้อมูล */}
        {weeklyStats.length === 0 && (
          <div className="text-center py-12 bg-white rounded-xl border border-dashed">
            <AlertCircle className="w-12 h-12 mx-auto mb-3 text-gray-300" />
            <p className="text-gray-500">ยังไม่มีข้อมูลการบันทึกกิจกรรม</p>
          </div>
        )}

        {/* ปุ่มดูย้อนหลังรายวัน */}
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