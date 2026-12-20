// app/admin/patients/[id]/baseline/page.tsx
// ✅ v2 — 20 ธ.ค. 2569: แก้ syntax + เปลี่ยนคำศัพท์ตามเอกสาร
// ✅ การแก้ไข:
//    1. แก้ syntax errors ทั้งหมด (& &, = >, space ใน identifier, select(''))
//    2. เปลี่ยน "ผู้ป่วย" → "ผู้รับบริการ" ทั้งหน้า
//    3. เปลี่ยน "PAM Level" → "ระดับความพร้อม"
//    4. เพิ่ม helper readinessBadgeClass/readinessBadgeText
//    5. คงฟีเจอร์เดิมครบ: โหลดข้อมูล, แสดงเป้าหมาย, บันทึกกิจกรรม
'use client';
import { useEffect, useState, Suspense } from 'react';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase/client';
import {
  checkSession,
  isSuperAdmin,
  getAccessibleHospitalIds,
  getUserHospitalInfo,
} from '@/lib/supabase/queries';
import {
  ArrowLeft, User, Phone, Mail, Calendar, MapPin, Edit,
  Route, FileText, Target, Heart, Activity, Clock,
  LogOut, Loader2, AlertCircle, Building2, Hospital,
  UserCheck, ClipboardCheck, Sparkles, History, TrendingUp,
  Trophy, CheckCircle2, Circle, Plus, Save
} from 'lucide-react';

// ============================================================
// 🎨 Helpers — ระดับความพร้อม (ตามเอกสารข้อ 2)
// ============================================================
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
const readinessFullText = (level?: string | null) => {
  switch (level) {
    case 'L4': return 'ระดับ 4 : มีความพร้อมสูงสุด';
    case 'L3': return 'ระดับ 3 : มีความพร้อมสูง';
    case 'L2': return 'ระดับ 2 : มีความพร้อมปานกลาง';
    case 'L1': return 'ระดับ 1 : มีความพร้อมต่ำ';
    default: return 'ยังไม่ได้ประเมิน';
  }
};

const formatThaiDate = (d: string | null | undefined) => {
  if (!d) return '-';
  const date = new Date(d);
  if (isNaN(date.getTime())) return '-';
  const m = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
  return `${date.getDate()} ${m[date.getMonth()]} ${date.getFullYear() + 543}`;
};

// ============================================================
// 🧩 Types
// ============================================================
interface Patient {
  id: string;
  first_name: string;
  last_name: string;
  hospital_number: string;
  id_card?: string;
  phone?: string;
  email?: string;
  birth_date?: string;
  age?: number;
  gender?: string;
  address?: string;
  province?: string;
  district?: string;
  subdistrict?: string;
  postal_code?: string;
  pam_level?: string;
  pam_score?: number;
  zone?: string;
  current_weight?: number;
  height?: number;
  bmi?: number;
  waist_circumference?: number;
  blood_sugar?: number;
  hba1c_level?: number;
  diabetes_type?: string;
  program_start_date?: string;
  hospital_id?: string;
  coach_id?: string | null;
  is_active?: boolean;
  created_at?: string;
  hospitals?: { id: string; name: string; type?: string; parent_id?: string | null } | null;
  coach_name?: string;
}

interface Activity {
  id: string;
  activity_code: string;
  activity_name_th: string;
  description_th?: string;
  activity_type: string;
  target_value?: string;
  unit?: string;
  pam_level?: string;
}

interface Goal {
  id: string;
  user_id: string;
  goal_type: string;
  goal_name: string;
  goal_name_th: string;
  target_days: number;
  target_value?: number;
  target_unit?: string;
  activity_id?: string;
  status: string;
  is_current?: boolean;
  round_number?: number;
  created_at?: string;
}

const LONG_TERM_GOALS = [
  { code: 'weight', name_th: 'น้ำหนักลด (Weight Reduction)', description: 'ลดลงอย่างน้อย 5-10% และลด Visceral Fat' },
  { code: 'glucose', name_th: 'น้ำตาลลง (Glucose Control)', description: 'ควบคุมระดับน้ำตาลในเลือดให้เข้าสู่เกณฑ์ปกติ' },
  { code: 'medication', name_th: 'ลดยาได้ (Medication De-escalation)', description: 'ปรับลดหรือหยุดยาภายใต้การกำกับของแพทย์' },
  { code: 'remission', name_th: 'ภาวะเบาหวานสงบ (Remission)', description: 'บรรลุ HbA1c < 6.5% โดยไม่ต้องใช้ยาต่อเนื่อง' },
];

const DEFAULT_DAYS_BY_LEVEL: Record<string, number> = {
  L2: 3, L3: 4, L4: 5,
};

// ============================================================
// 🖥️ BaselineContent
// ============================================================
function BaselineContent() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const patientId = params.id as string;
  const fromParam = searchParams.get('from');

  const [user, setUser] = useState<any>(null);
  const [userHospital, setUserHospital] = useState<any>(null);
  const [patient, setPatient] = useState<Patient | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorState, setErrorState] = useState<'none' | 'notfound' | 'denied'>('none');
  const [errorDetail, setErrorDetail] = useState('');
  const [saving, setSaving] = useState(false);

  const [activities, setActivities] = useState<Activity[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [primaryGoal, setPrimaryGoal] = useState('');
  const [primaryGoalNote, setPrimaryGoalNote] = useState('');
  const [weeklyNote, setWeeklyNote] = useState('');
  const [editedGoals, setEditedGoals] = useState<Record<string, { target_days: number; target_value?: string }>>({});

  const handleBack = () => {
    if (fromParam === 'care-pathway') {
      router.push(`/admin/patients/${patientId}/care-pathway`);
    } else {
      router.push(`/admin/patients/${patientId}`);
    }
  };

  useEffect(() => {
    const userData = checkSession();
    if (!userData) { router.push('/admin/login'); return; }
    if (!['admin', 'doctor', 'helper', 'osm'].includes(userData.role)) {
      alert('ไม่มีสิทธิ์เข้าถึง'); router.push('/admin/login'); return;
    }
    setUser(userData);
    getUserHospitalInfo(userData.id).then(setUserHospital).catch(() => {});
    loadData(patientId, userData);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId, router]);

  const loadData = async (pid: string, userData: any) => {
    try {
      setLoading(true);
      const { data: prof, error: e1 } = await supabase
        .from('profiles')
        .select('id, first_name, last_name, hospital_number, id_card, phone, email, birth_date, age, gender, address, province, district, subdistrict, postal_code, pam_level, pam_score, zone, current_weight, height, bmi, waist_circumference, blood_sugar, hba1c_level, diabetes_type, program_start_date, hospital_id, coach_id, is_active, created_at, primary_goal_code, hospitals:hospital_id(id, name, type, parent_id)')
        .eq('id', pid)
        .maybeSingle();
      if (e1) throw new Error('profiles: ' + e1.message);
      if (!prof) {
        setErrorDetail(`ไม่พบผู้รับบริการ id: ${pid}`);
        setErrorState('notfound');
        setLoading(false);
        return;
      }
      if (!isSuperAdmin(userData)) {
        const ids = await getAccessibleHospitalIds(userData.id);
        if (prof.hospital_id && !ids.includes(prof.hospital_id)) {
          setErrorState('denied');
          setLoading(false);
          return;
        }
      }
      let coachName = '-';
      if (prof.coach_id) {
        const { data: doc } = await supabase
          .from('doctors')
          .select('full_name_th')
          .eq('user_id', prof.coach_id)
          .maybeSingle();
        coachName = doc?.full_name_th || '-';
      }
      const p: Patient = { ...prof, coach_name: coachName };
      setPatient(p);
      setPrimaryGoal(prof.primary_goal_code || '');

      // โหลด activities ตาม pam_level
      const pamLevel = prof.pam_level || 'L2';
      const { data: actsData } = await supabase
        .from('activities')
        .select('*')
        .or(`pam_level.eq.${pamLevel},pam_level.eq.ALL`)
        .eq('is_active', true)
        .order('sort_order', { ascending: true });
      setActivities(actsData || []);

      // โหลด goals ปัจจุบัน
      const { data: goalsData } = await supabase
        .from('goals')
        .select('*')
        .eq('user_id', pid)
        .eq('goal_type', 'weekly_activity')
        .eq('status', 'active')
        .eq('is_current', true)
        .order('created_at', { ascending: false });
      setGoals(goalsData || []);

      const edits: Record<string, { target_days: number; target_value?: string }> = {};
      (goalsData || []).forEach((g: Goal) => {
        edits[g.goal_name] = {
          target_days: g.target_days,
          target_value: g.target_value?.toString() ?? '',
        };
      });
      setEditedGoals(edits);

      if (goalsData && goalsData.length > 0) {
        setPrimaryGoalNote(goalsData[0].primary_goal_note || '');
        setWeeklyNote(goalsData[0].weekly_goal_note || '');
      }

      setErrorState('none');
      setErrorDetail('');
    } catch (e: any) {
      console.error('❌ [loadData]', e);
      setErrorDetail(e?.message || String(e));
      setErrorState('notfound');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!patient) return;
    setSaving(true);
    try {
      // อัปเดต primary_goal_code
      await supabase.from('profiles')
        .update({ primary_goal_code: primaryGoal, updated_at: new Date().toISOString() })
        .eq('id', patientId);

      // สร้าง/อัปเดต goals
      const today = new Date().toISOString().split('T')[0];
      const defaultDays = DEFAULT_DAYS_BY_LEVEL[patient.pam_level || 'L2'] || 5;
      const newGoals = activities.map(activity => {
        const edit = editedGoals[activity.activity_code] || { target_days: defaultDays };
        return {
          user_id: patientId,
          goal_type: 'weekly_activity',
          goal_name: activity.activity_code,
          goal_name_th: activity.activity_name_th,
          target_days: edit.target_days,
          target_value: edit.target_value ? parseFloat(edit.target_value) : (activity.target_value ? parseFloat(activity.target_value) : null),
          target_unit: activity.unit || null,
          activity_id: activity.id,
          start_date: today,
          status: 'active',
          is_current: true,
          priority: 1,
          is_core_goal: true,
          created_by: user?.id,
          round_number: 1,
          primary_goal_note: primaryGoalNote || null,
          weekly_goal_note: weeklyNote || null,
        };
      });

      // ลบ goals เดิมก่อน
      await supabase.from('goals')
        .delete()
        .eq('user_id', patientId)
        .eq('goal_type', 'weekly_activity')
        .eq('is_current', true);

      const { error } = await supabase.from('goals').insert(newGoals);
      if (error) throw error;

      alert('✅ บันทึกข้อมูลพื้นฐานสำเร็จ!');
      router.push(`/admin/patients/${patientId}`);
    } catch (e: any) {
      console.error('❌ [handleSave]', e);
      alert('❌ บันทึกไม่สำเร็จ: ' + (e?.message || ''));
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateGoal = (goalName: string, field: 'target_days' | 'target_value', value: number | string) => {
    setEditedGoals(prev => ({
      ...prev,
      [goalName]: { ...prev[goalName], [field]: value },
    }));
  };

  const handleLogout = () => { logout(); router.push('/admin/login'); };

  const foodActivities = activities.filter(a => a.activity_type === 'food');
  const exerciseActivities = activities.filter(a => a.activity_type === 'exercise');
  const measurementActivities = activities.filter(a => a.activity_type === 'measurement');
  const restActivities = activities.filter(a => a.activity_type === 'rest');

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <Loader2 className="w-12 h-12 animate-spin text-blue-500 mx-auto mb-4" />
          <p className="text-gray-600">กำลังโหลดข้อมูลผู้รับบริการ...</p>
        </div>
      </div>
    );
  }

  if (errorState !== 'none' || !patient) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center max-w-lg">
          <AlertCircle className="w-16 h-16 mx-auto mb-4 text-red-300" />
          <h2 className="text-2xl font-bold text-gray-800 mb-2">
            {errorState === 'denied' ? 'ไม่มีสิทธิ์เข้าถึงผู้รับบริการนี้' : 'ไม่พบข้อมูลผู้รับบริการ'}
          </h2>
          {errorDetail && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-left">
              <p className="text-xs font-semibold text-red-600 mb-1">รายละเอียดข้อผิดพลาด:</p>
              <p className="text-xs text-red-700 font-mono break-all">{errorDetail}</p>
            </div>
          )}
          <div className="flex gap-2 justify-center">
            <button onClick={handleBack} className="px-6 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600">กลับ</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-12">
      {/* Header */}
      <div className="bg-white shadow-sm border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 py-6">
          <button onClick={handleBack} className="flex items-center gap-2 text-gray-600 hover:text-gray-800 mb-4">
            <ArrowLeft className="w-4 h-4" />
            {fromParam === 'care-pathway' ? 'กลับ Care Pathway' : 'กลับหน้าผู้รับบริการ'}
          </button>
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div>
              <h1 className="text-3xl font-bold text-gray-800 mb-2">📋 ข้อมูลพื้นฐานผู้รับบริการ</h1>
              <p className="text-gray-600">
                {patient.first_name} {patient.last_name} | HN: {patient.hospital_number} |{' '}
                <span className={`px-2 py-0.5 rounded-full text-sm font-semibold ${readinessBadgeClass(patient.pam_level)}`}>
                  ระดับความพร้อม: {readinessBadgeText(patient.pam_level)}
                </span>
              </p>
            </div>
            <div className="flex items-center gap-3">
              {userHospital && (
                <div className="text-right bg-blue-50 px-4 py-3 rounded-xl border border-blue-200">
                  <p className="font-semibold text-gray-800 text-sm">{user?.full_name_th}</p>
                  <p className="text-xs text-gray-500">{userHospital.name}</p>
                </div>
              )}
              <button onClick={handleLogout} className="flex items-center gap-2 px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600">
                <LogOut className="w-4 h-4" /> ออกจากระบบ
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-8 space-y-6">
        {/* ข้อมูลส่วนตัว */}
        <div className="bg-white rounded-xl shadow-sm border p-6">
          <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
            <User className="w-5 h-5 text-blue-600" /> ข้อมูลส่วนตัว
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <p className="text-xs text-gray-500">ชื่อ-นามสกุล</p>
              <p className="font-semibold text-gray-800">{patient.first_name} {patient.last_name}</p>
            </div>
            <div>
              <p className="text-xs text-gray-500">HN (Hospital Number)</p>
              <p className="font-semibold text-gray-800 font-mono">{patient.hospital_number || '-'}</p>
            </div>
            {patient.id_card && (
              <div>
                <p className="text-xs text-gray-500">เลขบัตรประชาชน</p>
                <p className="font-semibold text-gray-800 font-mono">{patient.id_card}</p>
              </div>
            )}
            {patient.phone && (
              <div>
                <p className="text-xs text-gray-500">โทรศัพท์</p>
                <p className="font-semibold text-gray-800 flex items-center gap-1"><Phone className="w-4 h-4" /> {patient.phone}</p>
              </div>
            )}
            {patient.email && (
              <div>
                <p className="text-xs text-gray-500">อีเมล</p>
                <p className="font-semibold text-gray-800 flex items-center gap-1"><Mail className="w-4 h-4" /> {patient.email}</p>
              </div>
            )}
            {patient.birth_date && (
              <div>
                <p className="text-xs text-gray-500">วันเกิด</p>
                <p className="font-semibold text-gray-800 flex items-center gap-1"><Calendar className="w-4 h-4" /> {formatThaiDate(patient.birth_date)}</p>
              </div>
            )}
            {patient.age && (
              <div>
                <p className="text-xs text-gray-500">อายุ</p>
                <p className="font-semibold text-gray-800">{patient.age} ปี</p>
              </div>
            )}
            {patient.gender && (
              <div>
                <p className="text-xs text-gray-500">เพศ</p>
                <p className="font-semibold text-gray-800">{patient.gender === 'female' ? 'หญิง' : patient.gender === 'male' ? 'ชาย' : patient.gender}</p>
              </div>
            )}
          </div>
        </div>

        {/* ข้อมูลสุขภาพ */}
        <div className="bg-white rounded-xl shadow-sm border p-6">
          <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
            <Heart className="w-5 h-5 text-red-600" /> ข้อมูลสุขภาพ
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="flex justify-between items-center py-2 border-b border-gray-100">
              <span className="text-sm text-gray-600">ระดับความพร้อม</span>
              <span className={`px-2 py-1 rounded-full text-xs font-semibold ${readinessBadgeClass(patient.pam_level)}`}>
                {readinessFullText(patient.pam_level)}
              </span>
            </div>
            {patient.pam_score != null && (
              <div className="flex justify-between items-center py-2 border-b border-gray-100">
                <span className="text-sm text-gray-600">PAM Score</span>
                <span className="font-bold text-gray-800">{patient.pam_score}</span>
              </div>
            )}
            {patient.zone && (
              <div className="flex justify-between items-center py-2 border-b border-gray-100">
                <span className="text-sm text-gray-600">PROMS Zone</span>
                <span className={`px-2 py-1 rounded-full text-xs font-semibold ${
                  patient.zone === 'Red Zone' ? 'bg-red-100 text-red-700' :
                  patient.zone === 'Yellow Zone' ? 'bg-yellow-100 text-yellow-700' :
                  'bg-green-100 text-green-700'
                }`}>{patient.zone}</span>
              </div>
            )}
            {patient.current_weight != null && (
              <div className="flex justify-between items-center py-2 border-b border-gray-100">
                <span className="text-sm text-gray-600">น้ำหนัก</span>
                <span className="font-bold text-gray-800">{patient.current_weight} กก.</span>
              </div>
            )}
            {patient.height != null && (
              <div className="flex justify-between items-center py-2 border-b border-gray-100">
                <span className="text-sm text-gray-600">ส่วนสูง</span>
                <span className="font-bold text-gray-800">{patient.height} ซม.</span>
              </div>
            )}
            {patient.bmi != null && (
              <div className="flex justify-between items-center py-2 border-b border-gray-100">
                <span className="text-sm text-gray-600">BMI</span>
                <span className="font-bold text-gray-800">{patient.bmi}</span>
              </div>
            )}
            {patient.waist_circumference != null && (
              <div className="flex justify-between items-center py-2 border-b border-gray-100">
                <span className="text-sm text-gray-600">รอบเอว</span>
                <span className="font-bold text-gray-800">{patient.waist_circumference} ซม.</span>
              </div>
            )}
            {patient.blood_sugar != null && (
              <div className="flex justify-between items-center py-2 border-b border-gray-100">
                <span className="text-sm text-gray-600">น้ำตาลในเลือด</span>
                <span className="font-bold text-gray-800">{patient.blood_sugar} mg/dL</span>
              </div>
            )}
            {patient.hba1c_level != null && (
              <div className="flex justify-between items-center py-2 border-b border-gray-100">
                <span className="text-sm text-gray-600">HbA1c</span>
                <span className="font-bold text-gray-800">{patient.hba1c_level}%</span>
              </div>
            )}
          </div>
        </div>

        {/* เป้าหมายหลัก 4 ประการ */}
        <div className="bg-white rounded-xl shadow-sm p-6 border mb-6">
          <h2 className="text-xl font-bold text-gray-800 mb-4 flex items-center gap-2">
            <Trophy className="w-5 h-5 text-purple-600" />
            เป้าหมายหลัก 4 ประการ (Core Performance Goals)
            <span className="text-sm font-normal text-gray-500 ml-2">- เลือก 1 ข้อที่เป็นเป้าหมายหลักของผู้รับบริการ</span>
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {LONG_TERM_GOALS.map((goal) => {
              const isSelected = primaryGoal === goal.code;
              return (
                <label key={goal.code}
                  className={`relative flex flex-col p-4 rounded-xl border-2 cursor-pointer transition-all ${isSelected
                    ? 'border-purple-500 bg-purple-50 shadow-md'
                    : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50'}`}>
                  <div className="flex items-start gap-3">
                    <div className="mt-1">
                      {isSelected ? <CheckCircle2 className="w-6 h-6 text-purple-600" /> : <Circle className="w-6 h-6 text-gray-400" />}
                    </div>
                    <div className="flex-1">
                      <p className={`font-bold mb-1 ${isSelected ? 'text-purple-900' : 'text-gray-800'}`}>{goal.name_th}</p>
                      <p className={`text-sm ${isSelected ? 'text-purple-700' : 'text-gray-600'}`}>{goal.description}</p>
                    </div>
                  </div>
                  <input type="radio" name="primaryGoal" value={goal.code} checked={isSelected}
                    onChange={(e) => setPrimaryGoal(e.target.value)}
                    className="hidden" />
                </label>
              );
            })}
          </div>
          <div className="mt-4 pt-4 border-t border-gray-200">
            <label className="block text-sm font-semibold text-gray-700 mb-2">📝 เป้าหมาย(หลัก) - หมายเหตุเพิ่มเติม</label>
            <textarea value={primaryGoalNote} onChange={(e) => setPrimaryGoalNote(e.target.value)}
              placeholder="กรอกหมายเหตุหรือคำแนะนำสำหรับเป้าหมายหลัก..."
              className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500 resize-none" rows={3} />
            <p className="text-xs text-gray-500 mt-1">💡 หมายเหตุนี้จะถูกบันทึกกับเป้าหมายหลักของผู้รับบริการ</p>
          </div>
        </div>

        {/* กิจกรรมตามประเภท */}
        {foodActivities.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm p-6 border mb-6">
            <h2 className="text-xl font-bold text-gray-800 mb-4">🍚 เป้าหมายรายสัปดาห์ - อาหาร</h2>
            <div className="space-y-4">
              {foodActivities.map((activity) => {
                const defaultDays = DEFAULT_DAYS_BY_LEVEL[patient.pam_level || 'L2'] || 5;
                const existingGoal = goals.find(g => g.goal_name === activity.activity_code);
                const currentDays = editedGoals[activity.activity_code]?.target_days || existingGoal?.target_days || defaultDays;
                return (
                  <div key={activity.id} className="flex items-center justify-between p-4 rounded-xl border border-gray-200">
                    <div className="flex-1">
                      <p className="font-semibold text-gray-800">{activity.activity_name_th}</p>
                      {activity.description_th && <p className="text-sm text-gray-500 mt-1">{activity.description_th}</p>}
                    </div>
                    <div className="flex items-center gap-4">
                      {activity.target_value && (
                        <div>
                          <label className="block text-xs text-gray-500 mb-1">ค่าเป้าหมาย</label>
                          <input type="number" step="0.1"
                            value={editedGoals[activity.activity_code]?.target_value || existingGoal?.target_value?.toString() || activity.target_value}
                            onChange={(e) => handleUpdateGoal(activity.activity_code, 'target_value', e.target.value)}
                            className="px-3 py-2 border border-gray-300 rounded-lg text-sm w-24" />
                        </div>
                      )}
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">วัน/สัปดาห์</label>
                        <select value={currentDays}
                          onChange={(e) => handleUpdateGoal(activity.activity_code, 'target_days', parseInt(e.target.value))}
                          className="px-3 py-2 border border-gray-300 rounded-lg text-sm">
                          {[1, 2, 3, 4, 5, 6, 7].map(day => <option key={day} value={day}>{day} วัน</option>)}
                        </select>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {exerciseActivities.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm p-6 border mb-6">
            <h2 className="text-xl font-bold text-gray-800 mb-4">🧘 เป้าหมายรายสัปดาห์ - ออกกำลังกาย</h2>
            <div className="space-y-4">
              {exerciseActivities.map((activity) => {
                const defaultDays = DEFAULT_DAYS_BY_LEVEL[patient.pam_level || 'L2'] || 5;
                const existingGoal = goals.find(g => g.goal_name === activity.activity_code);
                const currentDays = editedGoals[activity.activity_code]?.target_days || existingGoal?.target_days || defaultDays;
                return (
                  <div key={activity.id} className="flex items-center justify-between p-4 rounded-xl border border-gray-200">
                    <div className="flex-1">
                      <p className="font-semibold text-gray-800">{activity.activity_name_th}</p>
                      {activity.description_th && <p className="text-sm text-gray-500 mt-1">{activity.description_th}</p>}
                    </div>
                    <div className="flex items-center gap-4">
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">นาที/วัน</label>
                        <input type="number" min="5" max="120" step="5"
                          value={editedGoals[activity.activity_code]?.target_value || existingGoal?.target_value?.toString() || activity.target_value || '10'}
                          onChange={(e) => handleUpdateGoal(activity.activity_code, 'target_value', e.target.value)}
                          className="px-3 py-2 border border-gray-300 rounded-lg text-sm w-24" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">วัน/สัปดาห์</label>
                        <select value={currentDays}
                          onChange={(e) => handleUpdateGoal(activity.activity_code, 'target_days', parseInt(e.target.value))}
                          className="px-3 py-2 border border-gray-300 rounded-lg text-sm">
                          {[1, 2, 3, 4, 5, 6, 7].map(day => <option key={day} value={day}>{day} วัน</option>)}
                        </select>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {measurementActivities.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm p-6 border mb-6">
            <h2 className="text-xl font-bold text-gray-800 mb-4">📊 เป้าหมายรายสัปดาห์ - วัดและบันทึก</h2>
            <div className="space-y-4">
              {measurementActivities.map((activity) => {
                const defaultDays = DEFAULT_DAYS_BY_LEVEL[patient.pam_level || 'L2'] || 5;
                const existingGoal = goals.find(g => g.goal_name === activity.activity_code);
                const currentDays = editedGoals[activity.activity_code]?.target_days || existingGoal?.target_days || defaultDays;
                return (
                  <div key={activity.id} className="flex items-center justify-between p-4 rounded-xl border border-gray-200">
                    <div className="flex-1">
                      <p className="font-semibold text-gray-800">{activity.activity_name_th}</p>
                      {activity.description_th && <p className="text-sm text-gray-500 mt-1">{activity.description_th}</p>}
                    </div>
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">วัน/สัปดาห์</label>
                      <select value={currentDays}
                        onChange={(e) => handleUpdateGoal(activity.activity_code, 'target_days', parseInt(e.target.value))}
                        className="px-3 py-2 border border-gray-300 rounded-lg text-sm">
                        {[1, 2, 3, 4, 5, 6, 7].map(day => <option key={day} value={day}>{day} วัน</option>)}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {patient.pam_level === 'L4' && restActivities.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm p-6 border mb-6">
            <h2 className="text-xl font-bold text-gray-800 mb-4">🌙 เป้าหมายรายสัปดาห์ - พักผ่อน</h2>
            <div className="space-y-4">
              {restActivities.map((activity) => {
                const defaultDays = DEFAULT_DAYS_BY_LEVEL[patient.pam_level || 'L4'] || 5;
                const existingGoal = goals.find(g => g.goal_name === activity.activity_code);
                const currentDays = editedGoals[activity.activity_code]?.target_days || existingGoal?.target_days || defaultDays;
                return (
                  <div key={activity.id} className="flex items-center justify-between p-4 rounded-xl border border-gray-200">
                    <div className="flex-1">
                      <p className="font-semibold text-gray-800">{activity.activity_name_th}</p>
                      {activity.description_th && <p className="text-sm text-gray-500 mt-1">{activity.description_th}</p>}
                    </div>
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">วัน/สัปดาห์</label>
                      <select value={currentDays}
                        onChange={(e) => handleUpdateGoal(activity.activity_code, 'target_days', parseInt(e.target.value))}
                        className="px-3 py-2 border border-gray-300 rounded-lg text-sm">
                        {[1, 2, 3, 4, 5, 6, 7].map(day => <option key={day} value={day}>{day} วัน</option>)}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* หมายเหตุรายสัปดาห์ */}
        <div className="bg-white rounded-xl shadow-sm p-6 border mb-6">
          <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
            📝 หมายเหตุ(สัปดาห์) - คำแนะนำเพิ่มเติม
          </h2>
          <textarea value={weeklyNote} onChange={(e) => setWeeklyNote(e.target.value)}
            placeholder="กรอกหมายเหตุหรือคำแนะนำสำหรับเป้าหมายรายสัปดาห์ทั้งหมด..."
            className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 resize-none" rows={4} />
          <p className="text-xs text-gray-500 mt-2">
            💡 หมายเหตุนี้จะถูกบันทึกกับทุกกิจกรรมในสัปดาห์นี้ และจะแสดงเมื่อผู้รับบริการบันทึกกิจกรรมรายวัน
          </p>
        </div>

        {/* ปุ่มบันทึก */}
        <div className="flex gap-4">
          <button onClick={handleSave} disabled={saving}
            className="flex-1 bg-gradient-to-r from-green-500 to-emerald-600 text-white font-bold py-4 rounded-xl hover:from-green-600 hover:to-emerald-700 transition-all disabled:opacity-50 flex items-center justify-center gap-2">
            {saving ? (
              <><Loader2 className="w-5 h-5 animate-spin" /> กำลังบันทึก...</>
            ) : (
              <><Save className="w-5 h-5" /> บันทึกข้อมูลพื้นฐาน</>
            )}
          </button>
          <button onClick={handleBack} className="px-8 py-4 bg-gray-500 text-white font-bold rounded-xl hover:bg-gray-600 transition-all">
            ยกเลิก
          </button>
        </div>
      </div>
    </div>
  );
}

export default function BaselinePage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <Loader2 className="w-12 h-12 animate-spin text-blue-500" />
      </div>
    }>
      <BaselineContent />
    </Suspense>
  );
}