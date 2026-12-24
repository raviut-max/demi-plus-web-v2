// app/admin/patients/[id]/oneday/page.tsx
// ✅ v12 — 24 ธ.ค. 2569: แถบ 7 วันเลื่อนย้อนหลังได้ + หยุดที่วันแรกที่มี records
//    - ใช้ API route GET (service role ข้าม RLS)
//    - แถบแสดง 7 วันจาก selectedDate ย้อนหลัง (ไม่ใช่จากวันนี้)
//    - ปุ่ม "◀ โหลดวันก่อนหน้า" → ดึงข้อมูล 7 วันก่อนหน้า → append เข้า state
//    - ปุ่ม disable เมื่อถึงวันแรกที่มี records (oldestDate)
//    - Optimistic update หลังบันทึก (เร็ว)
'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase/client';
import { checkSession, isSuperAdmin, getAccessibleHospitalIds } from '@/lib/supabase/queries';
import {
  ArrowLeft, Loader2, AlertCircle, CheckCircle2, XCircle,
  Utensils, Dumbbell, Activity, Moon, Calendar,
  Edit3, Save, X, Check, ChevronLeft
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
  const [selectedDate, setSelectedDate] = useState<string>(new Date().toISOString().split('T')[0]);

  // ✅ v12: ref — ตั้ง selectedDate เฉพาะ initial load ครั้งเดียว
  const initialDateDoneRef = useRef(false);

  // ✅ v12: state สำหรับ infinite scroll ย้อนหลัง
  const [oldestDate, setOldestDate] = useState<string | null>(null); // วันแรกที่มี records
  const [loadingMore, setLoadingMore] = useState(false);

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
  // 📥 loadData — โหลดข้อมูลทั้งหมดจาก DB (เรียกเฉพาะตอน mount)
  // ============================================================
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

      // 2. โหลดกิจกรรมตามระดับความพร้อม
      const pamLevel = prof.pam_level || 'L2';
      const { data: actsData, error: e2 } = await supabase
        .from('activities')
        .select('id, activity_code, activity_name_th, activity_type')
        .or(`pam_level.eq.${pamLevel},pam_level.eq.ALL`)
        .eq('is_active', true)
        .order('sort_order', { ascending: true });
      if (e2) console.warn('[OneDay] activities error:', e2.message);
      setActivities(actsData || []);

      // 3. ✅ v12: โหลด records ผ่าน API route (service role ข้าม RLS)
      const startDate = new Date();
      startDate.setDate(startDate.getDate() - 14);
      const res = await fetch(
        `/api/admin/oneday-records?patientId=${patientId}&startDate=${startDate.toISOString().split('T')[0]}&userId=${user.id}`
      );
      const data = await res.json();
      
      if (!res.ok || !data.success) {
        console.error('❌ [loadData] API error:', data.error);
        setErrorDetail('โหลดข้อมูลกิจกรรมไม่สำเร็จ: ' + (data.error || 'เกิดข้อผิดพลาด'));
        setRecords([]);
      } else {
        console.log('📥 [loadData] ✅ ได้ records:', data.records?.length ?? 0, 'แถว');
        setRecords(data.records || []);

        // ✅ v12: หาวันแรกที่มี records (oldestDate)
        if (data.records && data.records.length > 0) {
          const dates = data.records.map((r: RecordData) => r.record_date);
          const oldest = dates.reduce((min: string, d: string) => d < min ? d : min, dates[0]);
          setOldestDate(oldest);
          console.log('📅 [loadData] oldestDate:', oldest);
        }
      }

      // ตั้ง selectedDate เฉพาะ initial load ครั้งเดียว
      if (!initialDateDoneRef.current) {
        if (data.records && data.records.length > 0) {
          setSelectedDate(data.records[0].record_date);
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
  }, [user, patientId]);

  useEffect(() => { loadData(); }, [loadData]);

  // ============================================================
  // 📊 คำนวณข้อมูล
  // ============================================================
  // ✅ v12: แถบ 7 วันจาก selectedDate ย้อนหลัง (ไม่ใช่จากวันนี้)
  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(selectedDate);
    d.setDate(d.getDate() - i);
    return d.toISOString().split('T')[0];
  }).reverse();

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
    const groups: Record<string, any[]> = {
      food: [], exercise: [], measurement: [], rest: [], other: [],
    };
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

  // ============================================================
  // ✅ v12: โหลดวันก่อนหน้า (infinite scroll ย้อนหลัง)
  // ============================================================
  const loadMoreDays = async () => {
    if (!user || !patientId || !oldestDate) return;
    
    // หาวันที่เก่าที่สุดในปัจจุบัน
    const currentOldest = records.length > 0
      ? records.reduce((min: string, r: RecordData) => r.record_date < min ? r.record_date : min, records[0].record_date)
      : selectedDate;

    // คำนวณ startDate = 7 วันก่อน currentOldest
    const newStartDate = new Date(currentOldest);
    newStartDate.setDate(newStartDate.getDate() - 7);
    const newStartDateStr = newStartDate.toISOString().split('T')[0];

    // คำนวณ endDate = 1 วันก่อน currentOldest (กันซ้ำ)
    const newEndDate = new Date(currentOldest);
    newEndDate.setDate(newEndDate.getDate() - 1);
    const newEndDateStr = newEndDate.toISOString().split('T')[0];

    setLoadingMore(true);
    try {
      const res = await fetch(
        `/api/admin/oneday-records?patientId=${patientId}&startDate=${newStartDateStr}&endDate=${newEndDateStr}&userId=${user.id}`
      );
      const data = await res.json();

      if (!res.ok || !data.success) {
        console.error('❌ [loadMore] API error:', data.error);
        return;
      }

      if (data.records && data.records.length > 0) {
        // ✅ v12: append ข้อมูลใหม่เข้า records state
        setRecords(prev => [...prev, ...data.records]);
        
        // อัปเดต oldestDate
        const dates = data.records.map((r: RecordData) => r.record_date);
        const newOldest = dates.reduce((min: string, d: string) => d < min ? d : min, dates[0]);
        setOldestDate(newOldest);
        console.log('📥 [loadMore] ✅ ได้', data.records.length, 'records | new oldestDate:', newOldest);
      } else {
        // ไม่มีข้อมูลเพิ่ม → ถึงวันแรกแล้ว
        console.log('📅 [loadMore] ไม่มีข้อมูลเพิ่ม → ถึงวันแรกแล้ว');
      }
    } catch (e: any) {
      console.error('❌ [loadMore]', e);
    } finally {
      setLoadingMore(false);
    }
  };

  // ✅ v12: เช็คว่าถึงวันแรกที่มี records แล้วหรือยัง
  const isAtOldestDate = (() => {
    if (!oldestDate) return false;
    const oldestInStrip = last7Days[0]; // วันที่ซ้ายสุดของแถบ
    return oldestInStrip <= oldestDate;
  })();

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
  // ✅ v12: handleSaveRecord — Optimistic update (เร็ว)
  // ============================================================
  const handleSaveRecord = async () => {
    if (!recordDate) return;
    setSavingRecord(true);
    try {
      console.log('📝 [saveRecord] เริ่มบันทึก:', recordDate, checkedActivities.size, 'รายการ');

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

      console.log('✅ [saveRecord] สำเร็จ: deleted=', data.deleted, ', inserted=', data.inserted);

      // ✅ v12: Optimistic update — update state โดยตรง
      setRecords(prev => {
        const withoutDate = prev.filter(r => r.record_date !== recordDate);
        const newRecords = Array.from(checkedActivities).map((actId, idx) => ({
          id: `temp-${Date.now()}-${idx}`,
          activity_id: actId,
          record_date: recordDate,
          is_completed: true,
          notes: null,
        }));
        console.log('🔄 [saveRecord] records:', prev.length, '→', withoutDate.length, '→', withoutDate.length + newRecords.length);
        return [...withoutDate, ...newRecords];
      });

      setSelectedDate(recordDate);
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
          <button onClick={handleBack} className="px-4 py-2 bg-blue-500 text-white rounded-lg">
            กลับ
          </button>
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
        {/* ===== แถบเลือก 7 วัน + ปุ่มโหลดวันก่อนหน้า ===== */}
        <div className="bg-white rounded-xl shadow-sm border p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-blue-600" /> ภาพรวม 7 วันล่าสุด
            </h3>
            <p className="text-xs text-gray-500">กด ✏️ บันทึก เพื่อติ๊กกิจกรรมของวันนั้น</p>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-2">
            {last7Days.map(dateStr => {
              const stats = getDayStats(dateStr);
              const isSelected = selectedDate === dateStr;
              const isToday = dateStr === new Date().toISOString().split('T')[0];
              return (
                <div key={dateStr} className="shrink-0 flex flex-col items-center gap-2">
                  <button
                    onClick={() => setSelectedDate(dateStr)}
                    className={`w-20 p-3 rounded-xl border-2 text-center transition-all ${
                      isSelected
                        ? 'border-blue-500 bg-blue-50 shadow-md'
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

          {/* ✅ v12: ปุ่มโหลดวันก่อนหน้า */}
          <div className="mt-3 flex justify-center">
            <button
              onClick={loadMoreDays}
              disabled={loadingMore || isAtOldestDate}
              className="flex items-center gap-2 px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-all disabled:opacity-50 disabled:cursor-not-allowed text-sm"
            >
              {loadingMore ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  กำลังโหลด...
                </>
              ) : isAtOldestDate ? (
                <>
                  <ChevronLeft className="w-4 h-4" />
                  ถึงวันแรกที่มีบันทึกแล้ว
                </>
              ) : (
                <>
                  <ChevronLeft className="w-4 h-4" />
                  โหลดวันก่อนหน้า (7 วัน)
                </>
              )}
            </button>
          </div>
          {oldestDate && (
            <p className="text-xs text-gray-400 text-center mt-2">
              ข้อมูลย้อนหลังถึง: {formatThaiDate(oldestDate)}
            </p>
          )}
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
          {Object.values(groupedActivities).flat().length === 0 && (
            <div className="text-center py-12 bg-white rounded-xl border border-dashed">
              <AlertCircle className="w-12 h-12 mx-auto mb-3 text-gray-300" />
              <p className="text-gray-500">ไม่พบกิจกรรมที่กำหนดสำหรับระดับความพร้อมนี้</p>
            </div>
          )}
        </div>
      </div>

      {/* ===== Modal บันทึกกิจกรรม ===== */}
      {showRecordModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b border-gray-200 p-4 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-gray-800 flex items-center gap-2">
                  <Edit3 className="w-5 h-5 text-blue-600" />
                  บันทึกกิจกรรม
                </h3>
                <p className="text-sm text-gray-500">
                  วันที่: {formatThaiDate(recordDate)}
                </p>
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
                      <Icon className="w-4 h-4" />
                      {meta.label}
                    </h4>
                    <div className="space-y-2">
                      {items.map(act => {
                        const isChecked = checkedActivities.has(act.id);
                        return (
                          <label
                            key={act.id}
                            className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                              isChecked
                                ? 'bg-white border-blue-300 shadow-sm'
                                : 'bg-white/50 border-gray-200 hover:border-gray-300'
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
                            {isChecked && (
                              <Check className="w-4 h-4 text-green-600 ml-auto" />
                            )}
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
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    กำลังบันทึก...
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    บันทึก ({checkedActivities.size} รายการ)
                  </>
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