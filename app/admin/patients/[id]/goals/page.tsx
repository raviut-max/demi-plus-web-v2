// app/admin/patients/[id]/goals/page.tsx
// ✅ v2.5 — 26 ธ.ค. 2569: แก้ข้อ 2 + 3 จากแผนปรับปรุง
//    ข้อ 2: ไม่ใช้ .delete() อีก → archive แถวปัจจุบันแทน (ประวัติไม่หาย)
//    ข้อ 3: เลขรอบ = max(round_number)+1 (ไม่ชนกัน) + สร้างครั้งแรกใส่ round/is_current
//    คง v2.4 ครบ: สีพาสเทลสด, 0 วัน (ยังจะไม่ทำ), ?? กันค่า 0, ปุ่มกลับ/ประวัติ
'use client';
import { useEffect, useState, Suspense } from 'react';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import {
  checkSession,
  logout,
  getGoalRoundCount,
  getLatestGoalRound,
} from '@/lib/supabase/queries';
import { supabase } from '@/lib/supabase/client';
import {
  ArrowLeft, LogOut, Save, Target, Trophy, Plus,
  CheckCircle2, Circle, Search, User, History, Calendar,
  Hospital, Building2, UserCheck, FileText, Route,
} from 'lucide-react';

// ===== Default days ตามระดับความพร้อม =====
const DEFAULT_DAYS_BY_LEVEL: Record<string, number> = {
  L2: 3, L3: 4, L4: 5,
};

// ===== Long-term Goals 4 ข้อ =====
const LONG_TERM_GOALS = [
  { code: 'weight', name_th: 'น้ำหนักลด (Weight Reduction)', description: 'ลดลงอย่างน้อย 5-10% และลด Visceral Fat' },
  { code: 'glucose', name_th: 'น้ำตาลลง (Glucose Control)', description: 'ควบคุมระดับน้ำตาลในเลือดให้เข้าสู่เกณฑ์ปกติ' },
  { code: 'medication', name_th: 'ลดยาได้ (Medication De-escalation)', description: 'ปรับลดหรือหยุดยาภายใต้การกำกับของแพทย์' },
  { code: 'remission', name_th: 'ภาวะเบาหวานสงบ (Remission)', description: 'บรรลุ HbA1c < 6.5% โดยไม่ต้องใช้ยาต่อเนื่อง' },
];

// ===== ระดับความพร้อม =====
const readinessBadgeClass = (level?: string | null) => {
  switch (level) {
    case 'L4': return 'bg-green-100 text-green-800 border border-green-300';
    case 'L3': return 'bg-blue-100 text-blue-800 border border-blue-300';
    case 'L2': return 'bg-yellow-100 text-yellow-800 border border-yellow-300';
    case 'L1': return 'bg-red-100 text-red-800 border border-red-300';
    default: return 'bg-gray-100 text-gray-600 border border-gray-300';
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
    case 'L4': return 'ระดับ 4 : มีความพร้อมสูงสุด — คุณคือระดับแชมป์เปี้ยน 🏆';
    case 'L3': return 'ระดับ 3 : มีความพร้อมสูง';
    case 'L2': return 'ระดับ 2 : มีความพร้อมปานกลาง';
    case 'L1': return 'ระดับ 1 : มีความพร้อมต่ำ';
    default: return 'ยังไม่ได้ประเมิน';
  }
};

// ===== Override ข้อความกิจกรรม (activity_code จริงจาก DB) =====
const ACTIVITY_TEXT: Record<string, { name_th?: string; description_th?: string; targetLabel?: string; targetUnit?: string }> = {
  carb_control: {
    name_th: 'ควบคุมคาร์บ',
    description_th: 'กินข้าว/แป้ง/ขนมปัง/ขนมหวานและน้ำตาลรวมแล้วไม่เกิน 5 คาร์บต่อวัน อย่างน้อย 5 วันต่อสัปดาห์',
    targetLabel: 'กินไม่เกิน',
    targetUnit: 'คาร์บ/วัน',
  },
  reduce_rice: {
    name_th: 'ลดข้าวหรือแป้ง',
    description_th: 'ลดปริมาณข้าวและแป้งจากที่เคยกิน',
    targetLabel: 'ลด',
    targetUnit: 'ทัพพี',
  },
  protein_intake: {
    name_th: 'กินโปรตีน',
    description_th: 'กินโปรตีนเทียบเท่าเนื้อสัตว์ 1 ฝ่ามือ อย่างน้อย 2 มือ/วัน',
    targetLabel: 'จำนวนมือ/วัน',
  },
  water_intake: {
    name_th: 'ดื่มน้ำ',
    description_th: 'ดื่มน้ำอย่างน้อย 1 ลิตรต่อวัน',
    targetLabel: 'ปริมาณขวด',
    targetUnit: 'ขวด (500 ml.)',
  },
  hiit: {
    name_th: 'ออกกำลังกายสลับช่วงหรืออินเทอร์วอล (Interval)',
    description_th: 'ออกกำลังกายแบบหนักสลับเบา',
  },
  cardio: {
    name_th: 'คาร์ดิโอ',
    description_th: 'ออกกำลังกายแบบแอโรบิก',
  },
  strengthening: {
    name_th: 'เวทเทรนนิ่ง',
    description_th: 'ออกกำลังกายเสริมสร้างกล้ามเนื้อ',
  },
  stretching: {
    name_th: 'ยืดเหยียด',
    description_th: 'ยืดเหยียดกล้ามเนื้อตามกำหนด',
  },
  sleep: {
    name_th: 'นอนหลับเพียงพอ',
    description_th: 'นอนหลับพักผ่อนให้เพียงพออย่างน้อย 7-8 ชั่วโมง/คืน',
  },
};
const applyText = (a: any) => {
  const o = ACTIVITY_TEXT[a.activity_code]
    || (a.activity_name_th?.includes('ไฮอินเทน') ? ACTIVITY_TEXT.hiit
      : a.activity_name_th?.includes('คาร์บ') ? ACTIVITY_TEXT.carb_control
      : a.activity_name_th?.includes('โปรตีน') ? ACTIVITY_TEXT.protein_intake
      : a.activity_name_th?.includes('น้ำ') ? ACTIVITY_TEXT.water_intake
      : a.activity_name_th?.includes('นอน') ? ACTIVITY_TEXT.sleep
      : a.activity_name_th?.includes('เวท') ? ACTIVITY_TEXT.strengthening
      : a.activity_name_th?.includes('ยืด') ? ACTIVITY_TEXT.stretching
      : null);
  return {
    name: o?.name_th || a.activity_name_th,
    desc: o?.description_th || a.description_th,
    targetLabel: o?.targetLabel || 'ค่าเป้าหมาย',
    targetUnit: o?.targetUnit || a.unit || '',
  };
};

interface Activity {
  id: string;
  activity_code: string;
  activity_name: string;
  activity_name_th: string;
  description_th: string | null;
  activity_type: string;
  pam_level: string;
  target_value: string | null;
  unit: string | null;
  sort_order: number;
}
interface Goal {
  id: string;
  user_id: string;
  goal_type: string;
  goal_name: string;
  goal_name_th: string;
  target_days: number;
  target_value: number | null;
  target_unit: string | null;
  activity_id: string | null;
  status: string;
  created_at: string;
  round_number?: number;
  primary_goal_note?: string;
  weekly_goal_note?: string;
}
interface UserHospital {
  id: string;
  name: string;
  type: 'main' | 'sub';
  parent_id: string | null;
  parent_hospital?: { id: string; name: string };
}

// ✅ v2.1: ตัวเลือกวัน/สัปดาห์ รวม 0 = ยังจะไม่ทำ
const DAY_OPTIONS = [0, 1, 2, 3, 4, 5, 6, 7];
const dayLabel = (d: number) => (d === 0 ? '0 วัน (ยังจะไม่ทำ)' : `${d} วัน`);

function PatientGoalsContent() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const patientId = params.id as string;
  const fromParam = searchParams.get('from');

  const [user, setUser] = useState<any>(null);
  const [userHospital, setUserHospital] = useState<UserHospital | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [patientPamLevel, setPatientPamLevel] = useState('');
  const [patientData, setPatientData] = useState<any>(null);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [editedGoals, setEditedGoals] = useState<Record<string, { target_days: number; target_value?: string }>>({});
  const [primaryGoal, setPrimaryGoal] = useState('');
  const [savingPrimaryGoal, setSavingPrimaryGoal] = useState(false);
  const [primaryGoalNote, setPrimaryGoalNote] = useState('');
  const [weeklyNote, setWeeklyNote] = useState('');
  const [currentRound, setCurrentRound] = useState(1);
  const [lastRecordedDate, setLastRecordedDate] = useState('');
  const [isSameDay, setIsSameDay] = useState(false);

  const handleBack = () => {
    if (fromParam === 'care-pathway') {
      router.push(`/admin/patients/${patientId}/care-pathway`);
    } else {
      router.push(`/admin/patients/${patientId}`);
    }
  };
  const handleGoHistory = () => {
    router.push(`/admin/goals-history?patient_id=${patientId}&from=patient-goals`);
  };

  useEffect(() => {
    const userData = checkSession();
    if (!userData) { router.push('/admin/login'); return; }
    if (!['admin', 'doctor', 'helper', 'osm'].includes(userData.role)) {
      alert('ไม่มีสิทธิ์เข้าถึง'); router.push('/admin/login'); return;
    }
    setUser(userData);
    loadUserHospital(userData.id);
    loadData(patientId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  const loadUserHospital = async (userId: string) => {
    try {
      const { data } = await supabase
        .from('users')
        .select('id, full_name_th, hospital_id, role')
        .eq('id', userId)
        .maybeSingle();
      if (data?.hospital_id) {
        const { data: hosp } = await supabase
          .from('hospitals')
          .select('id, name, type, parent_id')
          .eq('id', data.hospital_id)
          .maybeSingle();
        setUserHospital(hosp as UserHospital | null);
      }
    } catch (e) {
      console.error('❌ [loadUserHospital]', e);
    }
  };

  const loadData = async (pid: string) => {
    try {
      setLoading(true);
      const { data: prof } = await supabase
        .from('profiles')
        .select('id, first_name, last_name, hospital_number, pam_level, hospital_id, coach_id, hospitals(id, name, type)')
        .eq('id', pid)
        .maybeSingle();
      if (!prof) { setLoading(false); return; }
      setPatientData(prof);
      const pamLevel = prof.pam_level || 'L2';
      setPatientPamLevel(pamLevel);

      const { data: activitiesData } = await supabase
        .from('activities')
        .select('*')
        .or(`pam_level.eq.${pamLevel},pam_level.eq.ALL`)
        .eq('is_active', true)
        .order('sort_order', { ascending: true });
      setActivities(activitiesData || []);

      const { data: activeGoals } = await supabase
        .from('goals')
        .select('*')
        .eq('user_id', pid)
        .eq('goal_type', 'weekly_activity')
        .eq('status', 'active')
        .eq('is_current', true)
        .order('created_at', { ascending: false });
      const uniqueMap = new Map<string, Goal>();
      (activeGoals || []).forEach((g: Goal) => {
        if (!uniqueMap.has(g.goal_name)) uniqueMap.set(g.goal_name, g);
      });
      const uniqueGoals = Array.from(uniqueMap.values());
      setGoals(uniqueGoals);

      const edits: Record<string, { target_days: number; target_value?: string }> = {};
      uniqueGoals.forEach((g: Goal) => {
        edits[g.goal_name] = {
          target_days: g.target_days,
          target_value: g.target_value?.toString() ?? '',
        };
      });
      setEditedGoals(edits);

      const { data: profileData } = await supabase
        .from('profiles')
        .select('primary_goal_code')
        .eq('id', pid)
        .maybeSingle();
      setPrimaryGoal(profileData?.primary_goal_code || '');

      if (uniqueGoals.length > 0) {
        setPrimaryGoalNote(uniqueGoals[0].primary_goal_note || '');
        setWeeklyNote(uniqueGoals[0].weekly_goal_note || '');
      } else {
        setPrimaryGoalNote('');
        setWeeklyNote('');
      }

      const roundCount = await getGoalRoundCount(pid);
      setCurrentRound(roundCount);
      const latestRound = await getLatestGoalRound(pid);
      if (latestRound) {
        setLastRecordedDate(latestRound.created_at);
        const today = new Date().toISOString().split('T')[0];
        const lastDate = new Date(latestRound.created_at).toISOString().split('T')[0];
        setIsSameDay(today === lastDate);
      }
    } catch (e) {
      console.error('❌ [loadData]', e);
    } finally {
      setLoading(false);
    }
  };

  const handlePrimaryGoalChange = async (goalCode: string) => {
    setSavingPrimaryGoal(true);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ primary_goal_code: goalCode, updated_at: new Date().toISOString() })
        .eq('id', patientId);
      if (error) { alert('เกิดข้อผิดพลาด: ' + error.message); return; }
      setPrimaryGoal(goalCode);
    } finally {
      setSavingPrimaryGoal(false);
    }
  };

  // ============================================================
  // ✅ v2.5 (ข้อ 3): เลขรอบถัดไป = max(round_number) + 1 — ไม่ชนกันแน่นอน
  // ============================================================
  const getNextRoundNumber = async (): Promise<number> => {
    const { data } = await supabase
      .from('goals')
      .select('round_number')
      .eq('user_id', patientId)
      .eq('goal_type', 'weekly_activity');
    const maxRound = (data || []).reduce((m: number, g: any) => Math.max(m, g.round_number || 0), 0);
    return maxRound + 1;
  };

  // ============================================================
  // ✅ v2.5 (ข้อ 2): สร้างเป้าหมาย — ไม่ลบประวัติ, archive ของเดิมแทน
  // ============================================================
  const handleCreateDefaultGoals = async () => {
    if (!patientData || !patientPamLevel) return;
    if (!confirm(`ต้องการสร้างเป้าหมายเริ่มต้นสำหรับผู้รับบริการระดับ ${patientPamLevel} หรือไม่?\n\n(ประวัติเป้าหมายเดิมจะถูกเก็บไว้ ไม่ถูกลบ)`)) return;
    setSaving(true);
    try {
      // ✅ v2.5: archive แถว current เดิม (ถ้ามี) — ไม่ใช้ .delete() อีก
      await supabase.from('goals')
        .update({ is_current: false, status: 'archived', updated_at: new Date().toISOString() })
        .eq('user_id', patientId)
        .eq('goal_type', 'weekly_activity')
        .eq('is_current', true);

      const { data: activitiesData } = await supabase
        .from('activities')
        .select('*')
        .or(`pam_level.eq.${patientPamLevel},pam_level.eq.ALL`)
        .eq('is_active', true)
        .order('sort_order', { ascending: true });
      if (!activitiesData || activitiesData.length === 0) {
        alert('ไม่พบกิจกรรมในฐานข้อมูล'); return;
      }
      const defaultDays = DEFAULT_DAYS_BY_LEVEL[patientPamLevel] || 5;
      const today = new Date().toISOString().split('T')[0];
      const newRoundNumber = await getNextRoundNumber();
      const newGoals = activitiesData.map(activity => {
        const t = applyText(activity);
        return {
          user_id: patientId,
          goal_type: 'weekly_activity',
          goal_name: activity.activity_code,
          goal_name_th: t.name,
          target_days: defaultDays,
          target_value: activity.target_value ? parseFloat(activity.target_value) : null,
          target_unit: t.targetUnit || activity.unit || null,
          activity_id: activity.id,
          start_date: today,
          status: 'active',
          is_current: true,
          round_number: newRoundNumber,
          priority: 1,
          is_core_goal: true,
          created_by: user?.id,
        };
      });
      const { error } = await supabase.from('goals').insert(newGoals);
      if (error) { alert('เกิดข้อผิดพลาด: ' + error.message); return; }
      alert(`✅ สร้างเป้าหมายสำเร็จ: ${newGoals.length} กิจกรรม (รอบที่ ${newRoundNumber})`);
      loadData(patientId);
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

  // ============================================================
  // ✅ v2.5: บันทึกรอบใหม่ — archive แทน delete ทั้ง 2 กรณี
  // ============================================================
  const handleSaveNewRound = async () => {
    if (!patientPamLevel) { alert('กรุณาโหลดข้อมูลผู้รับบริการก่อน'); return; }
    const today = new Date().toISOString().split('T')[0];
    const { data: existingToday } = await supabase
      .from('goals')
      .select('id, goal_name, round_number, created_at')
      .eq('user_id', patientId)
      .eq('goal_type', 'weekly_activity')
      .eq('is_current', true)
      .gte('created_at', today + 'T00:00:00')
      .lte('created_at', today + 'T23:59:59');
    let msg = 'ต้องการบันทึกเป้าหมายรอบใหม่หรือไม่?\n\n';
    if (existingToday && existingToday.length > 0) {
      msg += `⚠️ บันทึกไปแล้ววันนี้ (${existingToday.length} กิจกรรม) — ต้องการบันทึกทับหรือไม่?\n(ของเดิมจะถูกเก็บเป็นประวัติ ไม่ลบ)`;
    } else {
      msg += 'ระบบจะเก็บเป้าหมายเดิมเป็นประวัติ และสร้างเป้าหมายใหม่แทน';
    }
    if (!confirm(msg)) return;
    setSaving(true);
    try {
      let newRoundNumber: number;
      if (existingToday && existingToday.length > 0) {
        // ✅ v2.5: archive แถววันนี้แทน delete — ใช้รอบเดิม
        await supabase.from('goals')
          .update({ is_current: false, status: 'archived', updated_at: new Date().toISOString() })
          .eq('user_id', patientId)
          .eq('goal_type', 'weekly_activity')
          .eq('is_current', true)
          .gte('created_at', today + 'T00:00:00')
          .lte('created_at', today + 'T23:59:59');
        newRoundNumber = existingToday[0].round_number || 1;
      } else {
        // ✅ v2.5: archive แถว current ทั้งหมด แล้วคำนวณรอบใหม่แบบ max+1
        await supabase.from('goals')
          .update({ is_current: false, status: 'archived', updated_at: new Date().toISOString() })
          .eq('user_id', patientId)
          .eq('goal_type', 'weekly_activity')
          .eq('is_current', true);
        newRoundNumber = await getNextRoundNumber();
      }
      const defaultDays = DEFAULT_DAYS_BY_LEVEL[patientPamLevel] || 5;
      const newGoals = activities.map(activity => {
        const edit = editedGoals[activity.activity_code] || { target_days: defaultDays };
        const t = applyText(activity);
        return {
          user_id: patientId,
          goal_type: 'weekly_activity' as const,
          goal_name: activity.activity_code,
          goal_name_th: t.name,
          target_days: edit.target_days,
          target_value: edit.target_value ? parseFloat(edit.target_value) : (activity.target_value ? parseFloat(activity.target_value) : null),
          target_unit: t.targetUnit || activity.unit || (activity.activity_type === 'exercise' ? 'minutes' : null),
          activity_id: activity.id,
          start_date: today,
          status: 'active',
          is_current: true,
          priority: 1,
          is_core_goal: true,
          created_by: user?.id,
          round_number: newRoundNumber,
          primary_goal_note: primaryGoalNote || null,
          weekly_goal_note: weeklyNote || null,
        };
      });
      const { error } = await supabase.from('goals').insert(newGoals);
      if (error) { alert('เกิดข้อผิดพลาด: ' + error.message); return; }
      alert(`✅ บันทึกเป้าหมายรอบใหม่สำเร็จ: ${newGoals.length} กิจกรรม (รอบที่ ${newRoundNumber})`);
      loadData(patientId);
    } finally {
      setSaving(false);
    }
  };

  const handleLogout = () => { logout(); router.push('/admin/login'); };

  const foodActivities = activities.filter(a => a.activity_type === 'food');
  const exerciseActivities = activities.filter(a => a.activity_type === 'exercise');
  const measurementActivities = activities.filter(a => a.activity_type === 'measurement');
  const restActivities = activities.filter(a => a.activity_type === 'rest');
  const formatDate = (d: string) => new Date(d).toLocaleDateString('th-TH', { year: 'numeric', month: 'long', day: 'numeric' });

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-sky-50">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
      </div>
    );
  }
  if (!patientData) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-sky-50">
        <div className="text-center">
          <p className="text-gray-600 mb-4">ไม่พบข้อมูลผู้รับบริการ</p>
          <button onClick={() => router.push('/admin/patients')} className="px-5 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600">กลับ</button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-sky-50 via-white to-emerald-50">
      {/* Header */}
      <div className="bg-white shadow-sm border-b border-sky-200">
        <div className="max-w-7xl mx-auto px-4 py-6">
          <div className="flex items-center justify-between flex-wrap gap-2 mb-2">
            <button onClick={handleBack} className="flex items-center gap-2 text-gray-600 hover:text-gray-800">
              <ArrowLeft className="w-4 h-4" />
              {fromParam === 'care-pathway' ? 'กลับ Care Pathway' : 'กลับหน้าผู้รับบริการ'}
            </button>
            <button onClick={handleGoHistory} className="flex items-center gap-2 px-3 py-1.5 bg-purple-50 border border-purple-300 text-purple-700 rounded-lg text-sm hover:bg-purple-100 font-medium">
              <FileText className="w-4 h-4" /> ดูประวัติเป้าหมาย
            </button>
          </div>
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div>
              <h1 className="text-2xl font-bold text-gray-800 mb-1">🎯 ตั้งเป้าหมายผู้รับบริการ</h1>
              <p className="text-gray-600">กำหนดและจัดการเป้าหมายผู้รับบริการ</p>
            </div>
            <div className="flex items-center gap-4">
              <div className="text-right bg-gradient-to-l from-blue-100 to-indigo-100 px-4 py-3 rounded-xl border border-blue-300">
                <div className="flex items-center gap-2 mb-2">
                  <div className="w-10 h-10 bg-blue-200 rounded-full flex items-center justify-center">
                    <UserCheck className="w-5 h-5 text-blue-700" />
                  </div>
                  <div>
                    <p className="font-semibold text-gray-800">{user?.full_name_th || 'ผู้ดูแลระบบ'}</p>
                    <p className="text-xs text-gray-600">
                      {user?.role === 'admin' ? '👑 ผู้ดูแลระบบ' : user?.role === 'doctor' ? '👨‍⚕️ แพทย์' : '👩‍💼 เจ้าหน้าที่'}
                    </p>
                  </div>
                </div>
                {userHospital ? (
                  <div className="border-t border-blue-300 pt-2 mt-2">
                    <div className="flex items-center gap-1 mb-1">
                      <Hospital className="w-3 h-3 text-blue-700" />
                      <span className="text-xs text-gray-700 font-medium">{userHospital.name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {userHospital.type === 'main' ? (
                        <span className="px-2 py-1 bg-blue-200 text-blue-800 rounded text-xs font-semibold">🏥 แม่ข่าย</span>
                      ) : (
                        <span className="px-2 py-1 bg-green-200 text-green-800 rounded text-xs font-semibold">🏥 ลูกข่าย</span>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-gray-500 mt-2">ไม่สังกัดโรงพยาบาล</p>
                )}
              </div>
              <button onClick={handleLogout} className="flex items-center gap-2 px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600 shadow-sm">
                <LogOut className="w-4 h-4" /> ออกจากระบบ
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-7xl mx-auto px-4 py-8">
        {/* Patient Info */}
        <div className="bg-blue-100/70 border border-blue-300 rounded-xl p-4 mb-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1">
              <p className="text-sm text-blue-900">
                <strong>ผู้รับบริการ:</strong> {patientData.hospital_number} - {patientData.first_name} {patientData.last_name}
              </p>
              <p className="text-sm text-blue-900 mt-1">
                <strong>ระดับความพร้อม:</strong>{' '}
                <span className={`px-2 py-0.5 rounded-full font-semibold ${readinessBadgeClass(patientPamLevel)}`}>
                  {readinessFullText(patientPamLevel)}
                </span>
                {' '}| <strong>จำนวนเป้าหมาย:</strong> {goals.length} กิจกรรม
                {patientPamLevel === 'L2' && ' (กฎทอง 5 ข้อ - เริ่มต้น 3 วัน/สัปดาห์)'}
                {patientPamLevel === 'L3' && ' (กฎทอง 5 ข้อ - เริ่มต้น 4 วัน/สัปดาห์)'}
                {patientPamLevel === 'L4' && ' (แชมป์เปี้ยน 8 กิจกรรม - เริ่มต้น 5 วัน/สัปดาห์)'}
              </p>
              <div className="mt-2 flex items-center gap-4">
                <div className="flex items-center gap-1 text-xs text-blue-700">
                  <History className="w-3 h-3" />
                  <span>รอบที่: <strong>{currentRound}</strong></span>
                </div>
                {lastRecordedDate && (
                  <div className="flex items-center gap-1 text-xs text-blue-700">
                    <Calendar className="w-3 h-3" />
                    <span>บันทึกครั้งล่าสุด: <strong>{formatDate(lastRecordedDate)}</strong></span>
                  </div>
                )}
                {isSameDay && (
                  <span className="text-xs bg-yellow-200 text-yellow-900 px-2 py-1 rounded-full font-semibold">⚠️ บันทึกวันนี้แล้ว</span>
                )}
              </div>
              <p className="text-xs text-blue-700 mt-1">
                💡 ปรับเปลี่ยนจำนวนวัน/สัปดาห์ (เลือก 0 = ยังจะไม่ทำ) แล้วกด "บันทึกเป้าหมายรอบใหม่" · ประวัติรอบเก่าถูกเก็บอัตโนมัติ ไม่ลบ
              </p>
            </div>
            {goals.length === 0 && (
              <button onClick={handleCreateDefaultGoals} disabled={saving}
                className="shrink-0 px-4 py-2 bg-green-500 text-white text-sm font-semibold rounded-lg hover:bg-green-600 transition-colors disabled:opacity-50 shadow-sm">
                🎯 สร้างเป้าหมาย
              </button>
            )}
          </div>
        </div>

        {/* Long-term Goals */}
        <div className="bg-purple-50 rounded-xl shadow-sm p-6 border border-purple-200 mb-6">
          <h2 className="text-xl font-bold text-purple-700 mb-4 flex items-center gap-2">
            <Trophy className="w-5 h-5 text-purple-600" />
            เป้าหมายหลัก 4 ประการ (Core Performance Goals)
            <span className="text-sm font-normal text-gray-600 ml-2">- เลือก 1 ข้อที่เป็นเป้าหมายหลักของผู้รับบริการ</span>
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {LONG_TERM_GOALS.map((goal) => {
              const isSelected = primaryGoal === goal.code;
              return (
                <label key={goal.code}
                  className={`relative flex flex-col p-4 rounded-xl border-2 cursor-pointer transition-all ${isSelected
                    ? 'border-purple-400 bg-purple-100 shadow-sm'
                    : 'border-purple-200 bg-white hover:border-purple-300 hover:bg-purple-100/50'}`}>
                  <div className="flex items-start gap-3">
                    <div className="mt-1">
                      {isSelected ? <CheckCircle2 className="w-6 h-6 text-purple-600" /> : <Circle className="w-6 h-6 text-purple-300" />}
                    </div>
                    <div className="flex-1">
                      <p className={`font-bold mb-1 ${isSelected ? 'text-purple-900' : 'text-gray-800'}`}>{goal.name_th}</p>
                      <p className={`text-sm ${isSelected ? 'text-purple-700' : 'text-gray-600'}`}>{goal.description}</p>
                    </div>
                  </div>
                  <input type="radio" name="primaryGoal" value={goal.code} checked={isSelected}
                    onChange={(e) => handlePrimaryGoalChange(e.target.value)}
                    disabled={savingPrimaryGoal} className="hidden" />
                </label>
              );
            })}
          </div>
          <div className="mt-4 pt-4 border-t border-purple-200">
            <label className="block text-sm font-semibold text-gray-700 mb-2">📝 เป้าหมาย(หลัก) - หมายเหตุเพิ่มเติม</label>
            <textarea value={primaryGoalNote} onChange={(e) => setPrimaryGoalNote(e.target.value)}
              placeholder="กรอกหมายเหตุหรือคำแนะนำสำหรับเป้าหมายหลัก..."
              className="w-full px-4 py-3 border border-purple-300 rounded-lg focus:ring-2 focus:ring-purple-300 resize-none bg-white" rows={3} />
            <p className="text-xs text-gray-500 mt-1">💡 หมายเหตุนี้จะถูกบันทึกกับเป้าหมายหลักของผู้รับบริการ</p>
          </div>
          {savingPrimaryGoal && <p className="text-sm text-gray-500 mt-3 text-center">กำลังบันทึก...</p>}
        </div>

        {/* Food Activities */}
        {foodActivities.length > 0 && (
          <div className="bg-orange-50 rounded-xl shadow-sm p-6 border border-orange-200 mb-6">
            <h2 className="text-xl font-bold text-orange-700 mb-4">🍚 เป้าหมายรายสัปดาห์ - อาหาร</h2>
            <div className="space-y-4">
              {foodActivities.map((activity) => {
                const t = applyText(activity);
                const defaultDays = DEFAULT_DAYS_BY_LEVEL[patientPamLevel] || 5;
                const existingGoal = goals.find(g => g.goal_name === activity.activity_code);
                const currentDays = editedGoals[activity.activity_code]?.target_days ?? existingGoal?.target_days ?? defaultDays;
                const isCarb = activity.activity_code === 'carb_control' || activity.activity_code === 'reduce_rice';
                return (
                  <div key={activity.id} className="flex items-center justify-between p-4 rounded-xl border border-orange-200 bg-white hover:bg-orange-100/70 transition-colors">
                    <div className="flex-1">
                      <p className="font-semibold text-gray-800">{t.name}</p>
                      {t.desc && <p className="text-sm text-gray-500 mt-1">{t.desc}</p>}
                    </div>
                    <div className="flex items-center gap-4">
                      {isCarb && (
                        <div>
                          <label className="block text-xs text-gray-500 mb-1">{t.targetLabel}</label>
                          <div className="flex items-center gap-1">
                            <input type="number" step="0.1"
                              value={editedGoals[activity.activity_code]?.target_value || existingGoal?.target_value?.toString() || activity.target_value || ''}
                              onChange={(e) => handleUpdateGoal(activity.activity_code, 'target_value', e.target.value)}
                              className="px-3 py-2 border border-orange-300 rounded-lg text-sm w-24 bg-white focus:ring-2 focus:ring-orange-300" />
                            <span className="text-xs text-gray-500">{t.targetUnit}</span>
                          </div>
                        </div>
                      )}
                      {activity.activity_code === 'protein_intake' && (
                        <div>
                          <label className="block text-xs text-gray-500 mb-1">{t.targetLabel}</label>
                          <input type="number" step="0.5"
                            value={editedGoals[activity.activity_code]?.target_value || existingGoal?.target_value?.toString() || activity.target_value || ''}
                            onChange={(e) => handleUpdateGoal(activity.activity_code, 'target_value', e.target.value)}
                            className="px-3 py-2 border border-orange-300 rounded-lg text-sm w-24 bg-white focus:ring-2 focus:ring-orange-300" />
                        </div>
                      )}
                      {activity.activity_code === 'water_intake' && (
                        <div>
                          <label className="block text-xs text-gray-500 mb-1">{t.targetLabel}</label>
                          <input type="number" step="1"
                            value={editedGoals[activity.activity_code]?.target_value || existingGoal?.target_value?.toString() || activity.target_value || ''}
                            onChange={(e) => handleUpdateGoal(activity.activity_code, 'target_value', e.target.value)}
                            className="px-3 py-2 border border-orange-300 rounded-lg text-sm w-24 bg-white focus:ring-2 focus:ring-orange-300" />
                        </div>
                      )}
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">วัน/สัปดาห์</label>
                        <select value={currentDays}
                          onChange={(e) => handleUpdateGoal(activity.activity_code, 'target_days', parseInt(e.target.value))}
                          className="px-3 py-2 border border-orange-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-orange-300">
                          {DAY_OPTIONS.map(day => <option key={day} value={day}>{dayLabel(day)}</option>)}
                        </select>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Exercise Activities */}
        {exerciseActivities.length > 0 && (
          <div className="bg-green-50 rounded-xl shadow-sm p-6 border border-green-200 mb-6">
            <h2 className="text-xl font-bold text-green-700 mb-4">🧘 เป้าหมายรายสัปดาห์ - ออกกำลังกาย</h2>
            <div className="space-y-4">
              {exerciseActivities.map((activity) => {
                const t = applyText(activity);
                const defaultDays = DEFAULT_DAYS_BY_LEVEL[patientPamLevel] || 5;
                const existingGoal = goals.find(g => g.goal_name === activity.activity_code);
                const currentDays = editedGoals[activity.activity_code]?.target_days ?? existingGoal?.target_days ?? defaultDays;
                return (
                  <div key={activity.id} className="flex items-center justify-between p-4 rounded-xl border border-green-200 bg-white hover:bg-green-100/70 transition-colors">
                    <div className="flex-1">
                      <p className="font-semibold text-gray-800">{t.name}</p>
                      {t.desc && <p className="text-sm text-gray-500 mt-1">{t.desc}</p>}
                    </div>
                    <div className="flex items-center gap-4">
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">นาที/วัน</label>
                        <input type="number" min="5" max="120" step="5"
                          value={editedGoals[activity.activity_code]?.target_value || existingGoal?.target_value?.toString() || activity.target_value || '10'}
                          onChange={(e) => handleUpdateGoal(activity.activity_code, 'target_value', e.target.value)}
                          className="px-3 py-2 border border-green-300 rounded-lg text-sm w-24 bg-white focus:ring-2 focus:ring-green-300" />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">วัน/สัปดาห์</label>
                        <select value={currentDays}
                          onChange={(e) => handleUpdateGoal(activity.activity_code, 'target_days', parseInt(e.target.value))}
                          className="px-3 py-2 border border-green-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-green-300">
                          {DAY_OPTIONS.map(day => <option key={day} value={day}>{dayLabel(day)}</option>)}
                        </select>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Measurement Activities */}
        {measurementActivities.length > 0 && (
          <div className="bg-sky-50 rounded-xl shadow-sm p-6 border border-sky-200 mb-6">
            <h2 className="text-xl font-bold text-sky-700 mb-4">📊 เป้าหมายรายสัปดาห์ - วัดและบันทึก</h2>
            <div className="space-y-4">
              {measurementActivities.map((activity) => {
                const t = applyText(activity);
                const defaultDays = DEFAULT_DAYS_BY_LEVEL[patientPamLevel] || 5;
                const existingGoal = goals.find(g => g.goal_name === activity.activity_code);
                const currentDays = editedGoals[activity.activity_code]?.target_days ?? existingGoal?.target_days ?? defaultDays;
                return (
                  <div key={activity.id} className="flex items-center justify-between p-4 rounded-xl border border-sky-200 bg-white hover:bg-sky-100/70 transition-colors">
                    <div className="flex-1">
                      <p className="font-semibold text-gray-800">{t.name}</p>
                      {t.desc && <p className="text-sm text-gray-500 mt-1">{t.desc}</p>}
                    </div>
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">วัน/สัปดาห์</label>
                      <select value={currentDays}
                        onChange={(e) => handleUpdateGoal(activity.activity_code, 'target_days', parseInt(e.target.value))}
                        className="px-3 py-2 border border-sky-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-sky-300">
                        {DAY_OPTIONS.map(day => <option key={day} value={day}>{dayLabel(day)}</option>)}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Rest Activities (L4 only) */}
        {patientPamLevel === 'L4' && restActivities.length > 0 && (
          <div className="bg-violet-50 rounded-xl shadow-sm p-6 border border-violet-200 mb-6">
            <h2 className="text-xl font-bold text-violet-700 mb-4">🌙 เป้าหมายรายสัปดาห์ - พักผ่อน</h2>
            <div className="space-y-4">
              {restActivities.map((activity) => {
                const t = applyText(activity);
                const defaultDays = DEFAULT_DAYS_BY_LEVEL[patientPamLevel] || 5;
                const existingGoal = goals.find(g => g.goal_name === activity.activity_code);
                const currentDays = editedGoals[activity.activity_code]?.target_days ?? existingGoal?.target_days ?? defaultDays;
                return (
                  <div key={activity.id} className="flex items-center justify-between p-4 rounded-xl border border-violet-200 bg-white hover:bg-violet-100/70 transition-colors">
                    <div className="flex-1">
                      <p className="font-semibold text-gray-800">{t.name}</p>
                      {t.desc && <p className="text-sm text-gray-500 mt-1">{t.desc}</p>}
                    </div>
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">วัน/สัปดาห์</label>
                      <select value={currentDays}
                        onChange={(e) => handleUpdateGoal(activity.activity_code, 'target_days', parseInt(e.target.value))}
                        className="px-3 py-2 border border-violet-300 rounded-lg text-sm bg-white focus:ring-2 focus:ring-violet-300">
                        {DAY_OPTIONS.map(day => <option key={day} value={day}>{dayLabel(day)}</option>)}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Weekly Note */}
        <div className="bg-amber-50 rounded-xl shadow-sm p-6 border border-amber-200 mb-6">
          <h2 className="text-lg font-bold text-amber-700 mb-4">📝 หมายเหตุ(สัปดาห์) - คำแนะนำเพิ่มเติม</h2>
          <textarea value={weeklyNote} onChange={(e) => setWeeklyNote(e.target.value)}
            placeholder="กรอกหมายเหตุหรือคำแนะนำสำหรับเป้าหมายรายสัปดาห์ทั้งหมด..."
            className="w-full px-4 py-3 border border-amber-300 rounded-lg focus:ring-2 focus:ring-amber-300 resize-none bg-white" rows={4} />
        </div>

        {/* Save Button */}
        {goals.length > 0 && (
          <div className="flex gap-4 mb-6">
            <button onClick={handleSaveNewRound} disabled={saving || activities.length === 0}
              className="flex-1 bg-gradient-to-r from-green-500 to-emerald-500 text-white font-bold py-4 rounded-xl hover:from-green-600 hover:to-emerald-600 transition-all disabled:opacity-50 flex items-center justify-center gap-2 shadow-md">
              {saving ? (
                <><div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div> กำลังบันทึก...</>
              ) : (
                <><Save className="w-5 h-5" /> {isSameDay ? `บันทึกทับรอบที่ ${currentRound} (วันเดิม)` : `บันทึกเป้าหมายรอบที่ ${currentRound + 1}`}</>
              )}
            </button>
          </div>
        )}

        {/* ปุ่มกลับ Care Pathway ท้ายหน้า */}
        <div className="bg-white rounded-xl shadow-sm p-6 border border-indigo-200 text-center">
          <button onClick={() => router.push(`/admin/patients/${patientId}/care-pathway`)}
            className="inline-flex items-center gap-2 px-6 py-3 bg-indigo-500 text-white rounded-lg hover:bg-indigo-600 font-semibold shadow-sm">
            <Route className="w-5 h-5" /> กลับ Care Pathway
          </button>
        </div>
      </div>
    </div>
  );
}

export default function PatientGoalsPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center bg-sky-50">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500"></div>
      </div>
    }>
      <PatientGoalsContent />
    </Suspense>
  );
}