// app/admin/patients/[id]/oneday/page.tsx
// ✅ v13 — 24 ธ.ค. 2569: เลื่อนหน้าต่าง 7 วันย้อนหลังได้ (◀ ▶) ไม่เลยวันแรกที่มีบันทึก
//    - โหลด records 90 วันครั้งเดียวผ่าน API route (service role ข้าม RLS)
//    - ปุ่ม ◀ เลื่อนหน้าต่าง 7 วัน — disable เมื่อถึงขอบวันแรก (oldestDate)
//    - ปุ่ม ▶ เลื่อนกลับ — disable เมื่อถึงวันนี้
//    - Optimistic update หลังบันทึก (เร็ว)
'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase/client';
import { checkSession, isSuperAdmin, getAccessibleHospitalIds } from '@/lib/supabase/queries';
import {
  ArrowLeft, Loader2, AlertCircle, CheckCircle2, XCircle,
  Utensils, Dumbbell, Activity, Moon, Calendar,
  Edit3, Save, X, Check, ChevronLeft, ChevronRight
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

const addDays = (dateStr: string, n: number) => {
  const d = new Date(dateStr);
  d.setDate(d.getDate() + n);
  return d.toISOString().split('T')[0];
};

const CATEGORY_META: Record<string, { label: string; icon: any; color: string; bg: string }> = {
  food:        { label: '🍚 อาหาร', icon: Utensils, color: 'text-orange-700', bg: 'bg-orange-50 border-orange-200' },
  exercise:    { label: '🏃 ออกกำลังกาย', icon: Dumbbell, color: 'text-green-700', bg: 'bg-green-50 border-green-200' },
  measurement: { label: '📊 วัดและบันทึก', icon: Activity, color: 'text-blue-700', bg: 'bg-blue-50 border-blue-200' },
  rest:        { label: '🌙 พักผ่อน', icon: Moon, color: 'text-violet-700', bg: 'bg-violet-50 border-violet-200' },
};

interface ActivityDef {
  id: string;
  activity_code: string;
  activity_name_th: string;
  activity_type: string;
}

interface RecordData {
  id: string;
  activity_id: string;
  record_date: string;
  is_completed: boolean;
  notes: string | null;
}

// ============================================================
// 🖥️ OneDayContent
// ============================================================
function OneDayContent() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const patientId = params.id as string;
  const fromParam = searchParams.get('from');

  const [user, setUser] = useState<any>(null);
  const [patient, setPatient] = useState<any>(null);
  const [activities, setActivities] = useState<ActivityDef[]>([]);
  const [records, setRecords] = useState<RecordData[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorDetail, setErrorDetail] = useState('');

  const todayStr = new Date().toISOString().split('T')[0];
  const [windowEnd, setWindowEnd] = useState<string>(todayStr); // วันขวาสุดของแถบ 7 วัน
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [oldestDate, setOldestDate] = useState<string | null>(null); // วันแรกที่มีบันทึก

  const initialDateDoneRef = useRef(false);

  // Modal บันทึก
  const [showRecordModal, setShowRecordModal] = useState(false);
  const [recordDate, setRecordDate] = useState<string>('');
  const [checkedActivities, setCheckedActivities] = useState<Set<string>>(new Set());
  const [savingRecord, setSavingRecord] = useState(false);

  useEffect(() => {
    const userData = checkSession();
    if (!userData) { router.push('/admin/login'); return; }
    if (!['admin', 'doctor', 'helper', 'osm'].includes(userData.role)) {
      alert('ไม่มีสิทธิ์เข้าถึง'); router.push('/admin/login'); return;
    }
    setUser(userData);
  }, [router]);

  // ============================================================
  // 📥 loadData — โหลด records 90 วันผ่าน API route (ข้าม RLS)
  // ============================================================
  const loadData = useCallback(async () => {
    if (!user || !patientId) return;
    setLoading(true);
    try {
      // 1. ผู้รับบริการ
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

      // 2. กิจกรรมตามระดับความพร้อม
      const pamLevel = prof.pam_level || 'L2';
      const { data: actsData, error: e2 } = await supabase
        .from('activities')
        .select('id, activity_code, activity_name_th, activity_type')
        .or(`pam_level.eq.${pamLevel},pam_level.eq.ALL`)
        .eq('is_active', true)
        .order('sort_order', { ascending: true });
      if (e2) console.warn('[OneDay] activities error:', e2.message);
      setActivities(actsData || []);

      // 3. ✅ v13: โหลด records 90 วันผ่าน API (service role)
      const startDate = addDays(todayStr, -90);
      const res = await fetch(
        `/api/admin/oneday-records?patientId=${patientId}&startDate=${startDate}&userId=${user.id}`
      );
      const data = await res.json();

      if (!res.ok || !data.success) {
        console.error('❌ [loadData] API error:', data.error);
        setRecords([]);
      } else {
        console.log('📥 [loadData] ✅ ได้ records:', data.records?.length ?? 0, 'แถว (90 วัน)');
        setRecords(data.records || []);

        // หาวันแรกที่มีบันทึก
        if (data.records && data.records.length > 0) {
          const oldest = data.records.reduce(
            (min: string, r: RecordData) => (r.record_date < min ? r.record_date : min),
            data.records[0].record_date
          );
          setOldestDate(oldest);
          console.log('📅 [loadData] oldestDate:', oldest);
        }
      }

      // ✅ ตั้ง selectedDate/windowEnd ครั้งเดียว (วันล่าสุดที่มีบันทึก หรือวันนี้)
      if (!initialDateDoneRef.current) {
        if (data.records && data.records.length > 0) {
          const latest = data.records.reduce(
            (max: string, r: RecordData) => (r.record_date > max ? r.record_date : max),
            data.records[0].record_date
          );
          setSelectedDate(latest);
          setWindowEnd(todayStr); // แถบเริ่มจากวันนี้ (ครอบคลุม latest เสมอ)
        }
        initialDateDoneRef.current = true;
      }

      setErrorDetail('');
    } catch (e: any) {
      console.error('❌ [OneDay]', e);
      setErrorDetail(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  }, [user, patientId, todayStr]);

  useEffect(() => { loadData(); }, [loadData]);

  // ============================================================
  // 📊 คำนวณข้อมูล
  // ============================================================
  // ✅ v13: แถบ 7 วันจาก windowEnd ย้อนหลัง (เลื่อนได้)
  const stripDays = Array.from({ length: 7 }, (_, i) => addDays(windowEnd, -(6 - i)));

  // ขอบล่างของหน้าต่าง: เลื่อนย้อนได้จน oldestDate ปรากฏในแถบ (ไม่เลยวันแรก)
  const minWindowEnd = oldestDate ? addDays(oldestDate, 6) : windowEnd;
  const canGoBack = windowEnd > minWindowEnd;
  const canGoForward = windowEnd < todayStr;

  const getDayStats = (dateStr: string) => {
    const dayRecords = records.filter(r => r.record_date === dateStr);
    const done = dayRecords.filter(r => r.is_completed).length;
    return {
      total: dayRecords.length,
      done,
      pct: dayRecords.length > 0 ? Math.round((done / dayRecords.length) * 100) : 0,
    };
  };

  const groupedActivities = (() => {
    const groups: Record<string, any[]> = { food: [], exercise: [], measurement: [], rest: [], other: [] };
    activities.forEach(act => {
      const type = act.activity_type || 'other';
      if (!groups[type]) groups[type] = [];
      const rec = records.find(r => r.activity_id === act.id && r.record_date === selectedDate);
      groups[type].push({
        ...act,
        isRecorded: !!rec,
        isCompleted: rec?.is_completed || false,
        notes: rec?.notes || '',
      });
    });
    return groups;
  })();

  const handleBack = () => {
    if (fromParam === 'care-pathway') {
      router.push(`/admin/patients/${patientId}/care-pathway`);
    } else {
      router.push(`/admin/patients/${patientId}`);
    }
  };

  // ✅ v13: เลื่อนหน้าต่าง
  const goBackWeek = () => {
    if (!canGoBack) return;
    const newEnd = addDays(windowEnd, -7);
    const clamped = newEnd < minWindowEnd ? minWindowEnd : newEnd;
    setWindowEnd(clamped);
    setSelectedDate(clamped); // ยืนเลือกวันขวาสุดของหน้าต่างใหม่
  };

  const goForwardWeek = () => {
    if (!canGoForward) return;
    const newEnd = addDays(windowEnd, 7);
    const clamped = newEnd > todayStr ? todayStr : newEnd;
    setWindowEnd(clamped);
    setSelectedDate(clamped);
  };

  const openRecordModal = (dateStr: string) => {
    setRecordDate(dateStr);
    setSelectedDate(dateStr);
    const dayRecords = records.filter(r => r.record_date === dateStr && r.is_completed);
    const checked = new Set(dayRecords.map(r => r.activity_id));
    setCheckedActivities(checked);
    setShowRecordModal(true);
  };

  const toggleActivity = (activityId: string) => {
    setCheckedActivities(prev => {
      const next = new Set(prev);
      if (next.has(activityId)) next.delete(activityId);
      else next.add(activityId);
      return next;
    });
  };

  // ============================================================
  // ✅ v13: handleSaveRecord — API POST + Optimistic update
  // ============================================================
  const handleSaveRecord = async () => {
    if (!recordDate) return;
    setSavingRecord(true);
    try {
      const res = await fetch('/api/admin/oneday-records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patientId,
          recordDate,
          activityIds: Array.from(checkedActivities),
          userId: user?.id,
        }),
      });
      const data = await res.json();
      console.log('📥 [saveRecord] response:', data);

      if (!res.ok || !data.success) {
        throw new Error(data.error || 'บันทึกไม่สำเร็จ');
      }

      // Optimistic update
      setRecords(prev => {
        const withoutDate = prev.filter(r => r.record_date !== recordDate);
        const newRecords = Array.from(checkedActivities).map((actId, idx) => ({
          id: `temp-${Date.now()}-${idx}`,
          activity_id: actId,
          record_date: recordDate,
          is_completed: true,
          notes: null,
        }));
        return [...withoutDate, ...newRecords];
      });

      // อัปเดต oldestDate ถ้าบันทึกวันเก่ากว่าเดิม
      setOldestDate(prev => (!prev || recordDate < prev) ? recordDate : prev);

      setSelectedDate(recordDate);
      // ถ้าวันที่บันทึกอยู่นอกหน้าต่าง → เลื่อนหน้าต่างให้ครอบคลุม
      if (recordDate < stripDays[0] || recordDate > windowEnd) {
        setWindowEnd(recordDate > todayStr ? todayStr : recordDate);
      }
      setShowRecordModal(false);
      setRecordDate('');
      setCheckedActivities(new Set());

      alert(`✅ บันทึกกิจกรรมวันที่ ${formatThaiDate(recordDate)} สำเร็จ!\n\nจำนวน: ${checkedActivities.size} รายการ`);
    } catch (e: any) {
      console.error('❌ [saveRecord]', e);
      alert(`❌ บันทึกไม่สำเร็จ\n\n${e?.message || 'เกิดข้อผิดพลาด'}`);
    } finally {
      setSavingRecord(false);
    }
  };

  // ============================================================
  // 🖥️ Render
  // ============================================================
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
            <div className="w-10 h-10 bg-gradient-to-br from-sky-400 to-violet-500 rounded-full flex items-center justify-center">
              <Calendar className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-gray-800">ชีวิต 1 วันของฉัน</h1>
              <p className="text-xs text-gray-500">
                {patient.first_name} {patient.last_name} | ระดับความพร้อม: {patient.pam_level || 'L2'}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 py-6 space-y-6">
        {/* ===== แถบ 7 วัน + ปุ่มเลื่อนหน้าต่าง ===== */}
        <div className="bg-white rounded-xl shadow-sm border p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-blue-600" />
              ภาพรวม 7 วัน ({formatThaiDate(stripDays[0])} - {formatThaiDate(stripDays[6])})
            </h3>
            <p className="text-xs text-gray-500">กด ✏️ บันทึก เพื่อติ๊กกิจกรรมของวันนั้น</p>
          </div>

          {/* ✅ v13: ปุ่มเลื่อนหน้าต่าง */}
          <div className="flex items-center justify-between mb-3">
            <button
              onClick={goBackWeek}
              disabled={!canGoBack}
              className="flex items-center gap-1 px-3 py-1.5 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 text-sm disabled:opacity-40 disabled:cursor-not-allowed"
              title={canGoBack ? 'ย้อนกลับไป 7 วัน' : 'ถึงวันแรกที่มีบันทึกแล้ว'}
            >
              <ChevronLeft className="w-4 h-4" /> ย้อน 7 วัน
            </button>
            <div className="text-xs text-gray-500">
              {oldestDate ? `มีบันทึกตั้งแต่ ${formatThaiDate(oldestDate)}` : 'ยังไม่มีบันทึก'}
              {!canGoBack && oldestDate && ' · ถึงขอบวันแรกแล้ว'}
            </div>
            <button
              onClick={goForwardWeek}
              disabled={!canGoForward}
              className="flex items-center gap-1 px-3 py-1.5 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 text-sm disabled:opacity-40 disabled:cursor-not-allowed"
              title={canGoForward ? 'ถัดไป 7 วัน' : 'ถึงวันนี้แล้ว'}
            >
              ถัดไป 7 วัน <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex gap-2 overflow-x-auto pb-2">
            {stripDays.map(dateStr => {
              const stats = getDayStats(dateStr);
              const isSelected = selectedDate === dateStr;
              const isToday = dateStr === todayStr;
              const isBeforeOldest = oldestDate ? dateStr < oldestDate : false;
              return (
                <div key={dateStr} className="shrink-0 flex flex-col items-center gap-2">
                  <button
                    onClick={() => setSelectedDate(dateStr)}
                    className={`w-20 p-3 rounded-xl border-2 text-center transition-all ${
                      isSelected
                        ? 'border-blue-500 bg-blue-50 shadow-md'
                        : isBeforeOldest
                          ? 'border-gray-100 bg-gray-50 opacity-60'
                          : 'border-gray-200 bg-white hover:border-blue-300'
                    }`}
                  >
                    <p className={`text-xs font-bold ${isToday ? 'text-blue-600' : 'text-gray-600'}`}>
                      {isToday ? 'วันนี้' : formatThaiDate(dateStr).split(' ')[0]}
                    </p>
                    <p className="text-lg font-bold text-gray-800 mt-1">
                      {new Date(dateStr).getDate()}
                    </p>
                    <div className="mt-2">
                      {stats.total > 0 ? (
                        <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                          stats.pct >= 80 ? 'bg-green-100 text-green-700' :
                          stats.pct >= 50 ? 'bg-yellow-100 text-yellow-700' : 'bg-red-100 text-red-700'
                        }`}>
                          {stats.done}/{stats.total}
                        </span>
                      ) : (
                        <span className="text-[10px] text-gray-400">ไม่มีข้อมูล</span>
                      )}
                    </div>
                  </button>
                  <button
                    onClick={() => openRecordModal(dateStr)}
                    className="w-20 py-1.5 bg-gradient-to-r from-blue-500 to-cyan-500 text-white rounded-lg text-xs font-medium hover:from-blue-600 hover:to-cyan-600 transition-all flex items-center justify-center gap-1 shadow-sm"
                    title={`บันทึกกิจกรรมวันที่ ${formatThaiDate(dateStr)}`}
                  >
                    <Edit3 className="w-3 h-3" />
                    บันทึก
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* ===== รายละเอียดวันที่เลือก ===== */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-lg font-bold text-gray-800">
              รายละเอียดวันที่ {formatThaiDate(selectedDate)}
            </h2>
            <span className="text-xs text-gray-500 bg-gray-100 px-3 py-1 rounded-full">
              กิจกรรมตามระดับความพร้อม: {patient.pam_level || 'L2'}
            </span>
          </div>
          <div className="space-y-4">
            {(['food', 'exercise', 'measurement', 'rest'] as const).map(type => {
              const meta = CATEGORY_META[type];
              const Icon = meta.icon;
              const items = groupedActivities[type] || [];
              if (items.length === 0) return null;
              const doneCount = items.filter(i => i.isCompleted).length;
              return (
                <div key={type} className={`rounded-xl border-2 ${meta.bg} overflow-hidden`}>
                  <div className="p-4 border-b border-gray-200/50 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Icon className={`w-5 h-5 ${meta.color}`} />
                      <h3 className={`font-bold ${meta.color}`}>{meta.label}</h3>
                    </div>
                    <span className="text-xs font-semibold text-gray-600 bg-white px-2 py-1 rounded-lg border">
                      ทำได้ {doneCount} / {items.length}
                    </span>
                  </div>
                  <div className="divide-y divide-gray-200/50">
                    {items.map(item => (
                      <div key={item.id} className="p-4 flex items-start gap-3">
                        <div className="shrink-0 mt-0.5">
                          {item.isRecorded ? (
                            item.isCompleted ? (
                              <CheckCircle2 className="w-6 h-6 text-green-500" />
                            ) : (
                              <XCircle className="w-6 h-6 text-red-400" />
                            )
                          ) : (
                            <div className="w-6 h-6 rounded-full border-2 border-gray-300" />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className={`text-sm font-medium ${item.isCompleted ? 'text-gray-800' : 'text-gray-500 line-through'}`}>
                            {item.activity_name_th}
                          </p>
                          {item.isRecorded && item.notes && (
                            <p className="text-xs text-amber-700 mt-1 bg-amber-50 p-2 rounded border border-amber-200">
                              📝 {item.notes}
                            </p>
                          )}
                          {!item.isRecorded && (
                            <p className="text-xs text-gray-400 mt-1 italic">ผู้รับบริการยังไม่ได้บันทึก</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* ===== Modal บันทึกกิจกรรม ===== */}
      {showRecordModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b border-gray-200 p-4 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-gray-800 flex items-center gap-2">
                  <Edit3 className="w-5 h-5 text-blue-600" /> บันทึกกิจกรรม
                </h3>
                <p className="text-sm text-gray-500">วันที่: {formatThaiDate(recordDate)}</p>
              </div>
              <button
                onClick={() => { setShowRecordModal(false); setRecordDate(''); }}
                className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg"
                disabled={savingRecord}
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-4">
              {(['food', 'exercise', 'measurement', 'rest'] as const).map(type => {
                const meta = CATEGORY_META[type];
                const Icon = meta.icon;
                const items = activities.filter(a => a.activity_type === type);
                if (items.length === 0) return null;
                return (
                  <div key={type} className={`rounded-lg border-2 ${meta.bg} p-4`}>
                    <h4 className={`font-bold mb-3 flex items-center gap-2 ${meta.color}`}>
                      <Icon className="w-4 h-4" /> {meta.label}
                    </h4>
                    <div className="space-y-2">
                      {items.map(act => {
                        const isChecked = checkedActivities.has(act.id);
                        return (
                          <label
                            key={act.id}
                            className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                              isChecked ? 'bg-white border-blue-300 shadow-sm' : 'bg-white/50 border-gray-200 hover:border-gray-300'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleActivity(act.id)}
                              className="w-5 h-5 text-blue-600 rounded focus:ring-2 focus:ring-blue-500"
                              disabled={savingRecord}
                            />
                            <span className={`text-sm font-medium ${isChecked ? 'text-gray-800' : 'text-gray-600'}`}>
                              {act.activity_name_th}
                            </span>
                            {isChecked && <Check className="w-4 h-4 text-green-600 ml-auto" />}
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="sticky bottom-0 bg-white border-t border-gray-200 p-4 flex gap-3">
              <button
                onClick={() => { setShowRecordModal(false); setRecordDate(''); }}
                className="flex-1 px-4 py-2 bg-gray-200 text-gray-700 rounded-lg hover:bg-gray-300 font-medium"
                disabled={savingRecord}
              >
                ยกเลิก
              </button>
              <button
                onClick={handleSaveRecord}
                disabled={savingRecord}
                className="flex-1 px-4 py-2 bg-gradient-to-r from-blue-500 to-cyan-500 text-white rounded-lg hover:from-blue-600 hover:to-cyan-600 font-medium flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {savingRecord ? (
                  <><Loader2 className="w-4 h-4 animate-spin" /> กำลังบันทึก...</>
                ) : (
                  <><Save className="w-4 h-4" /> บันทึก ({checkedActivities.size} รายการ)</>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function OneDayPage() {
  return <OneDayContent />;
}