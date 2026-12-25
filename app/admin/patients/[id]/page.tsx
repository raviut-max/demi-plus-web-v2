// app/admin/patients/[id]/page.tsx
// ✅ v8 — 26 ธ.ค. 2569: Zone มีสีจริง (Green=เขียวสด) + ปุ่มเด่นขึ้นอีกนิด
//    - zoneBadgeClass: Green=green-500/white, Yellow=amber-400, Red=red-500/white
//    - ลิงก์ด่วน: พื้น -100 + ขอบ -300 + ไอคอนวงกลม -500 (เด่นแต่ไม่ฉูดฉาด)
//    - ปุ่มแก้ไข/ออกจากระบบ = solid เขียว/แดง
//    - Logic เดิมครบ: select('*'), allSettled, ErrorBoundary, dream ?from=patient
'use client';
import { useEffect, useState, Suspense, Component, type ReactNode } from 'react';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase/client';
import {
  checkSession, isSuperAdmin, getAccessibleHospitalIds, getUserHospitalInfo, logout,
} from '@/lib/supabase/queries';
import {
  ArrowLeft, User, Phone, Mail, Calendar, MapPin, Edit,
  Route, FileText, Target, Heart, Activity, Clock,
  LogOut, Loader2, AlertCircle, Hospital, UserCheck,
  ClipboardCheck, Sparkles, History, Users, Briefcase,
  GraduationCap, ShieldAlert, Pill, Stethoscope, StickyNote,
} from 'lucide-react';

// ============================================================
// 🛡️ ErrorBoundary
// ============================================================
class PatientErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; msg: string }> {
  constructor(props: any) { super(props); this.state = { hasError: false, msg: '' }; }
  static getDerivedStateFromError(err: Error) { return { hasError: true, msg: err?.message || String(err) }; }
  componentDidCatch(err: Error, info: any) { console.error('❌ [PatientDetail ErrorBoundary]', err, info?.componentStack); }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-gray-50">
          <div className="text-center max-w-lg p-8 bg-white rounded-xl shadow-sm border border-red-200">
            <AlertCircle className="w-14 h-14 mx-auto mb-4 text-red-400" />
            <h2 className="text-xl font-bold text-gray-800 mb-2">หน้ารายละเอียดเกิดข้อผิดพลาด</h2>
            <p className="text-xs font-mono text-red-600 bg-red-50 p-2 rounded mb-4 break-all">{this.state.msg}</p>
            <button onClick={() => this.setState({ hasError: false, msg: '' })}
              className="px-5 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 shadow-sm">ลองใหม่อีกครั้ง</button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// ============================================================
// 🎨 Helpers
// ============================================================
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
    case 'L4': return 'ระดับ 4 : มีความพร้อมสูงสุด';
    case 'L3': return 'ระดับ 3 : มีความพร้อมสูง';
    case 'L2': return 'ระดับ 2 : มีความพร้อมปานกลาง';
    case 'L1': return 'ระดับ 1 : มีความพร้อมต่ำ';
    default: return 'ยังไม่ได้ประเมิน';
  }
};
// ✅ v8: Zone มีสีจริง — Green = เขียวสด (ไม่ใช่เทา)
const zoneBadgeClass = (zone?: string | null) => {
  switch (zone) {
    case 'Green Zone': return 'bg-green-500 text-white border border-green-600';
    case 'Yellow Zone': return 'bg-amber-400 text-amber-950 border border-amber-500';
    case 'Red Zone': return 'bg-red-500 text-white border border-red-600';
    default: return 'bg-gray-200 text-gray-700 border border-gray-300';
  }
};
const formatThaiDate = (d: string | null | undefined) => {
  if (!d) return '-';
  const date = new Date(d);
  if (isNaN(date.getTime())) return '-';
  const m = ['มกราคม','กุมภาพันธ์','มีนาคม','เมษายน','พฤษภาคม','มิถุนายน','กรกฎาคม','สิงหาคม','กันยายน','ตุลาคม','พฤศจิกายน','ธันวาคม'];
  return `${date.getDate()} ${m[date.getMonth()]} ${date.getFullYear() + 543}`;
};
const jsonbToList = (v: any): string[] => {
  if (!v) return [];
  if (Array.isArray(v)) {
    return v.map((x) => {
      if (typeof x === 'string') return x;
      if (x && typeof x === 'object') return x.name || x.label || x.medication || x.text || JSON.stringify(x);
      return String(x);
    });
  }
  if (typeof v === 'string') return v ? [v] : [];
  if (typeof v === 'object') return Object.values(v).map(String);
  return [];
};

function InfoBox({ label, tint = 'bg-gray-50 border-gray-200', children }: { label: string; tint?: string; children: ReactNode }) {
  return (
    <div className={`${tint} rounded-lg p-3 border`}>
      <p className="text-[11px] font-medium text-gray-500 mb-1">{label}</p>
      <div className="font-semibold text-gray-800 text-sm flex items-center gap-1.5 flex-wrap">{children}</div>
    </div>
  );
}
function HealthRow({ label, children, last = false }: { label: string; children: ReactNode; last?: boolean }) {
  return (
    <div className={`flex justify-between items-center py-2.5 ${last ? '' : 'border-b border-gray-100'}`}>
      <span className="text-sm text-gray-600">{label}</span>
      <span className="font-semibold text-sm">{children}</span>
    </div>
  );
}

// ============================================================
// 🧩 Types
// ============================================================
interface Patient {
  id: string;
  first_name?: string; last_name?: string;
  hospital_number?: string; id_card?: string;
  phone?: string; email?: string;
  birth_date?: string; age?: number; gender?: string;
  address_line1?: string; house_number?: string; soi?: string; road?: string;
  village_no?: string; village_name?: string;
  subdistrict?: string; district?: string; province?: string; postal_code?: string;
  pam_level?: string; pam_score?: number; zone?: string;
  current_weight?: number; height?: number; bmi?: number; waist_circumference?: number;
  blood_sugar?: number; hba1c_level?: number; diabetes_type?: string;
  diabetes_duration_years?: number; diagnosis_date?: string;
  program_start_date?: string; last_visit_date?: string;
  current_medications?: any; complications?: any; notes?: string;
  occupation?: string; education_level?: string;
  emergency_contact_name?: string; emergency_contact_phone?: string; emergency_contact_relationship?: string;
  status?: string; current_step?: string; primary_goal_code?: string;
  hospital_id?: string; coach_id?: string | null; is_active?: boolean;
  created_at?: string; updated_at?: string;
  hospitals?: { id: string; name: string; type?: string; parent_id?: string | null } | null;
  coach_name?: string;
}
interface PatientStats {
  screenings: number; followups: number; goals: number; dreams: number; records: number; appointments: number;
}

// ============================================================
// 🖥️ PatientDetailContent
// ============================================================
function PatientDetailContent() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const patientId = params.id as string;
  const fromParam = searchParams.get('from');

  const [user, setUser] = useState<any>(null);
  const [userHospital, setUserHospital] = useState<any>(null);
  const [patient, setPatient] = useState<Patient | null>(null);
  const [stats, setStats] = useState<PatientStats>({ screenings: 0, followups: 0, goals: 0, dreams: 0, records: 0, appointments: 0 });
  const [loading, setLoading] = useState(true);
  const [errorState, setErrorState] = useState<'none' | 'notfound' | 'denied'>('none');
  const [errorDetail, setErrorDetail] = useState('');

  const handleBack = () => {
    if (fromParam === 'appointments') router.push('/admin/appointments/view');
    else if (fromParam === 'care-pathway' || fromParam === 'care-pathway-dashboard') router.push('/admin/care-pathway-dashboard');
    else router.push('/admin/patients');
  };

  useEffect(() => {
    const userData = checkSession();
    if (!userData) { router.push('/admin/login'); return; }
    if (!['admin', 'doctor', 'helper', 'osm'].includes(userData.role)) {
      alert('ไม่มีสิทธิ์เข้าถึง'); router.push('/admin/login'); return;
    }
    setUser(userData);
    getUserHospitalInfo(userData.id).then(setUserHospital).catch(() => {});
    loadPatient(patientId, userData);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patientId, router]);

  const loadPatient = async (pid: string, userData: any) => {
    try {
      setLoading(true);
      const { data: prof, error: e1 } = await supabase
        .from('profiles')
        .select('*, hospitals:hospital_id(id, name, type, parent_id)')
        .eq('id', pid)
        .maybeSingle();
      if (e1) throw new Error('profiles: ' + e1.message);
      if (!prof) {
        setErrorDetail(`ไม่พบผู้รับบริการ id: ${pid}`);
        setErrorState('notfound'); setLoading(false); return;
      }
      if (!isSuperAdmin(userData)) {
        const ids = await getAccessibleHospitalIds(userData.id);
        if (prof.hospital_id && !ids.includes(prof.hospital_id)) {
          setErrorState('denied'); setLoading(false); return;
        }
      }

      const results = await Promise.allSettled([
        supabase.from('users').select('id_card').eq('id', pid).maybeSingle(),
        prof.coach_id
          ? supabase.from('doctors').select('full_name_th').eq('user_id', prof.coach_id).maybeSingle()
          : Promise.resolve({ data: null }),
        supabase.from('screenings').select('id', { count: 'exact', head: true }).eq('user_id', pid),
        supabase.from('appointment_followups').select('id', { count: 'exact', head: true }).eq('user_id', pid),
        supabase.from('goals').select('id', { count: 'exact', head: true }).eq('user_id', pid).eq('goal_type', 'weekly_activity'),
        supabase.from('patient_dreams').select('id', { count: 'exact', head: true }).eq('user_id', pid),
        supabase.from('records').select('id', { count: 'exact', head: true }).eq('user_id', pid),
        supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('patient_id', pid),
      ]);
      const countOf = (i: number) => {
        const r = results[i];
        return r.status === 'fulfilled' ? ((r.value as any)?.count || 0) : 0;
      };
      const usersIdCard = results[0].status === 'fulfilled' ? (results[0].value as any)?.data?.id_card : null;

      setPatient({
        ...prof,
        id_card: usersIdCard || undefined,
        coach_name: results[1].status === 'fulfilled' ? ((results[1].value as any)?.data?.full_name_th || '-') : '-',
      });
      setStats({
        screenings: countOf(2), followups: countOf(3), goals: countOf(4),
        dreams: countOf(5), records: countOf(6), appointments: countOf(7),
      });
      setErrorState('none'); setErrorDetail('');
    } catch (e: any) {
      console.error('❌ [loadPatient]', e);
      setErrorDetail(e?.message || String(e));
      setErrorState('notfound');
    } finally { setLoading(false); }
  };

  const handleLogout = () => { logout(); router.push('/admin/login'); };

  const fullAddress = patient ? [
    patient.house_number ? `บ้านเลขที่ ${patient.house_number}` : null,
    patient.village_no ? `หมู่ ${patient.village_no}` : null,
    patient.village_name || null,
    patient.soi ? `ซอย ${patient.soi}` : null,
    patient.road ? `ถนน ${patient.road}` : null,
    patient.address_line1 || null,
    patient.subdistrict ? `ต.${patient.subdistrict}` : null,
    patient.district ? `อ.${patient.district}` : null,
    patient.province ? `จ.${patient.province}` : null,
    patient.postal_code || null,
  ].filter(Boolean).join(' ') : '';

  const medications = jsonbToList(patient?.current_medications);
  const complications = jsonbToList(patient?.complications);

  // ✅ v8: ลิงก์ด่วน — พื้น -100 + ขอบ -300 + ไอคอนวงกลม -500 (เด่นขึ้นแต่ไม่ฉูดฉาด)
  const quickLinks = [
    { icon: <Route className="w-4 h-4 text-white" />, label: 'Care Pathway', href: `/admin/patients/${patientId}/care-pathway`, tile: 'bg-indigo-100 border-indigo-300 text-indigo-900 hover:bg-indigo-200', chip: 'bg-indigo-500' },
    { icon: <ClipboardCheck className="w-4 h-4 text-white" />, label: 'แบบประเมิน', href: `/admin/screening?patient_id=${patientId}`, tile: 'bg-purple-100 border-purple-300 text-purple-900 hover:bg-purple-200', chip: 'bg-purple-500' },
    { icon: <Users className="w-4 h-4 text-white" />, label: 'รู้จักชีวิต', href: `/admin/patients/${patientId}/lifestyle?from=patient`, tile: 'bg-teal-100 border-teal-300 text-teal-900 hover:bg-teal-200', chip: 'bg-teal-500' },
    { icon: <Target className="w-4 h-4 text-white" />, label: 'เป้าหมาย', href: `/admin/patients/${patientId}/goals`, tile: 'bg-green-100 border-green-300 text-green-900 hover:bg-green-200', chip: 'bg-green-500' },
    { icon: <Sparkles className="w-4 h-4 text-white" />, label: 'ความฝัน', href: `/admin/patients/${patientId}/dream?from=patient`, tile: 'bg-pink-100 border-pink-300 text-pink-900 hover:bg-pink-200', chip: 'bg-pink-500' },
    { icon: <Activity className="w-4 h-4 text-white" />, label: 'ชีวิต 1 วัน', href: `/admin/patients/${patientId}/oneday`, tile: 'bg-cyan-100 border-cyan-300 text-cyan-900 hover:bg-cyan-200', chip: 'bg-cyan-500' },
    { icon: <Clock className="w-4 h-4 text-white" />, label: 'นัดหมาย', href: `/admin/patients/${patientId}/appointments`, tile: 'bg-orange-100 border-orange-300 text-orange-900 hover:bg-orange-200', chip: 'bg-orange-500' },
    { icon: <History className="w-4 h-4 text-white" />, label: 'ประวัติติดตาม', href: `/admin/patients/${patientId}/followup-history`, tile: 'bg-blue-100 border-blue-300 text-blue-900 hover:bg-blue-200', chip: 'bg-blue-500' },
    { icon: <FileText className="w-4 h-4 text-white" />, label: 'ระเบียน PDF', href: `/admin/reports/patient-record/${patientId}`, tile: 'bg-red-100 border-red-300 text-red-900 hover:bg-red-200', chip: 'bg-red-500' },
  ];

  // ✅ v8: stats ไอคอนพื้นสีสด + ตัวเลขสีเข้ม
  const statCards = [
    { label: 'แบบประเมิน', value: stats.screenings, icon: <ClipboardCheck className="w-5 h-5 text-white" />, chip: 'bg-purple-500', num: 'text-purple-700' },
    { label: 'ติดตามผล', value: stats.followups, icon: <History className="w-5 h-5 text-white" />, chip: 'bg-blue-500', num: 'text-blue-700' },
    { label: 'เป้าหมาย', value: stats.goals, icon: <Target className="w-5 h-5 text-white" />, chip: 'bg-green-500', num: 'text-green-700' },
    { label: 'ความฝัน', value: stats.dreams, icon: <Sparkles className="w-5 h-5 text-white" />, chip: 'bg-pink-500', num: 'text-pink-700' },
    { label: 'บันทึกกิจกรรม', value: stats.records, icon: <Activity className="w-5 h-5 text-white" />, chip: 'bg-cyan-500', num: 'text-cyan-700' },
    { label: 'นัดหมาย', value: stats.appointments, icon: <Clock className="w-5 h-5 text-white" />, chip: 'bg-orange-500', num: 'text-orange-700' },
  ];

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
        <div className="text-center max-w-lg bg-white rounded-xl shadow-sm p-8 border border-red-200">
          <AlertCircle className="w-16 h-16 mx-auto mb-4 text-red-400" />
          <h2 className="text-2xl font-bold text-gray-800 mb-2">
            {errorState === 'denied' ? 'ไม่มีสิทธิ์เข้าถึงผู้รับบริการนี้' : 'ไม่พบข้อมูลผู้รับบริการ'}
          </h2>
          {errorDetail && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-left">
              <p className="text-xs font-semibold text-red-600 mb-1">รายละเอียดข้อผิดพลาด:</p>
              <p className="text-xs text-red-700 font-mono break-all">{errorDetail}</p>
            </div>
          )}
          <button onClick={handleBack} className="px-6 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 shadow-sm">กลับ</button>
        </div>
      </div>
    );
  }

  const initials = `${patient.first_name?.[0] || ''}${patient.last_name?.[0] || ''}` || '?';

  return (
    <div className="min-h-screen bg-gray-50 pb-12">
      {/* Header */}
      <div className="bg-white border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 py-6">
          <button onClick={handleBack} className="flex items-center gap-2 text-gray-600 hover:text-gray-800 mb-4 text-sm">
            <ArrowLeft className="w-4 h-4" />
            {fromParam === 'appointments' ? 'กลับหน้าดูนัดหมาย' : fromParam === 'care-pathway' || fromParam === 'care-pathway-dashboard' ? 'กลับภาพรวม Care Pathway' : 'กลับรายการผู้รับบริการ'}
          </button>
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-xl bg-blue-100 border border-blue-200 flex items-center justify-center text-xl font-bold text-blue-700">
                {initials}
              </div>
              <div>
                <h1 className="text-2xl font-bold text-gray-800 mb-1.5">
                  {patient.first_name} {patient.last_name}
                </h1>
                <div className="flex items-center gap-2 flex-wrap text-xs">
                  <span className="px-2.5 py-1 bg-gray-100 text-gray-700 border border-gray-300 rounded-full font-medium">
                    HN: {patient.hospital_number || '-'}
                  </span>
                  <span className={`px-2.5 py-1 rounded-full font-bold ${readinessBadgeClass(patient.pam_level)}`}>
                    {readinessBadgeText(patient.pam_level)}
                  </span>
                  {/* ✅ v8: Zone สีจริง — Green Zone = เขียวสด */}
                  {patient.zone && (
                    <span className={`px-2.5 py-1 rounded-full font-bold shadow-sm ${zoneBadgeClass(patient.zone)}`}>
                      {patient.zone}
                    </span>
                  )}
                  {userHospital && (
                    <span className="px-2.5 py-1 bg-blue-50 text-blue-700 border border-blue-200 rounded-full font-medium">
                      🏥 {userHospital.name}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {/* ✅ v8: ปุ่ม solid เด่นขึ้น */}
              <button onClick={() => router.push(`/admin/patients/${patientId}/edit`)}
                className="flex items-center gap-2 px-4 py-2 bg-green-500 text-white rounded-lg hover:bg-green-600 font-semibold text-sm shadow-sm">
                <Edit className="w-4 h-4" /> แก้ไข
              </button>
              <button onClick={handleLogout}
                className="flex items-center gap-2 px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600 font-semibold text-sm shadow-sm">
                <LogOut className="w-4 h-4" /> ออกจากระบบ
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-8 space-y-6">
        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          {statCards.map((s, i) => (
            <div key={i} className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 flex items-center gap-3 hover:shadow-md transition-shadow">
              <div className={`w-10 h-10 ${s.chip} rounded-lg flex items-center justify-center shrink-0 shadow-sm`}>
                {s.icon}
              </div>
              <div>
                <p className="text-[11px] text-gray-500">{s.label}</p>
                <p className={`text-xl font-bold ${s.num}`}>{s.value}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Quick Links */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
          <h2 className="text-lg font-bold text-gray-800 mb-4">⚡ ลิงก์ด่วน</h2>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
            {quickLinks.map((link, i) => (
              <button key={i} onClick={() => router.push(link.href)}
                className={`${link.tile} rounded-xl p-4 flex flex-col items-center gap-2 border shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all`}>
                <span className={`w-9 h-9 ${link.chip} rounded-lg flex items-center justify-center shadow-sm`}>
                  {link.icon}
                </span>
                <span className="text-sm font-bold">{link.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* ข้อมูลส่วนตัว */}
          <div className="lg:col-span-2 bg-white rounded-xl shadow-sm border border-gray-200 p-6">
            <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
              <span className="w-8 h-8 bg-blue-500 rounded-lg flex items-center justify-center shadow-sm"><User className="w-4 h-4 text-white" /></span>
              ข้อมูลส่วนตัว
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <InfoBox label="ชื่อ-นามสกุล">{patient.first_name} {patient.last_name}</InfoBox>
              <InfoBox label="HN (Hospital Number)"><span className="font-mono">{patient.hospital_number || '-'}</span></InfoBox>
              {patient.id_card && (
                <InfoBox label="เลขบัตรประชาชน"><span className="font-mono">{patient.id_card}</span></InfoBox>
              )}
              {patient.phone && (
                <InfoBox label="โทรศัพท์"><Phone className="w-4 h-4 text-blue-500" /> {patient.phone}</InfoBox>
              )}
              {patient.email && (
                <InfoBox label="อีเมล"><Mail className="w-4 h-4 text-blue-500" /> {patient.email}</InfoBox>
              )}
              {patient.birth_date && (
                <InfoBox label="วันเกิด"><Calendar className="w-4 h-4 text-blue-500" /> {formatThaiDate(patient.birth_date)}</InfoBox>
              )}
              {patient.age != null && (
                <InfoBox label="อายุ">{patient.age} ปี</InfoBox>
              )}
              {patient.gender && (
                <InfoBox label="เพศ">{patient.gender === 'female' ? 'หญิง' : patient.gender === 'male' ? 'ชาย' : patient.gender}</InfoBox>
              )}
              {patient.occupation && (
                <InfoBox label="อาชีพ"><Briefcase className="w-4 h-4 text-blue-500" /> {patient.occupation}</InfoBox>
              )}
              {patient.education_level && (
                <InfoBox label="ระดับการศึกษา"><GraduationCap className="w-4 h-4 text-blue-500" /> {patient.education_level}</InfoBox>
              )}
              {fullAddress && (
                <div className="md:col-span-2">
                  <InfoBox label="ที่อยู่" tint="bg-blue-50 border-blue-200">
                    <MapPin className="w-4 h-4 text-blue-600 shrink-0" /> <span className="font-medium">{fullAddress}</span>
                  </InfoBox>
                </div>
              )}
            </div>

            {(patient.emergency_contact_name || patient.emergency_contact_phone) && (
              <div className="mt-4 bg-red-50 border border-red-200 rounded-lg p-4">
                <h3 className="text-sm font-bold text-red-700 mb-3 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4" /> ผู้ติดต่อฉุกเฉิน
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
                  <div className="bg-white rounded-lg p-2.5 border border-red-200">
                    <p className="text-[11px] text-gray-500">ชื่อ</p>
                    <p className="font-semibold text-gray-800">{patient.emergency_contact_name || '-'}</p>
                  </div>
                  <div className="bg-white rounded-lg p-2.5 border border-red-200">
                    <p className="text-[11px] text-gray-500">ความสัมพันธ์</p>
                    <p className="font-semibold text-gray-800">{patient.emergency_contact_relationship || '-'}</p>
                  </div>
                  <div className="bg-white rounded-lg p-2.5 border border-red-200">
                    <p className="text-[11px] text-gray-500">โทรศัพท์</p>
                    <p className="font-semibold text-gray-800">{patient.emergency_contact_phone || '-'}</p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* ข้อมูลสุขภาพ */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
            <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
              <span className="w-8 h-8 bg-rose-500 rounded-lg flex items-center justify-center shadow-sm"><Heart className="w-4 h-4 text-white" /></span>
              ข้อมูลสุขภาพ
            </h2>
            <div>
              <HealthRow label="ระดับความพร้อม">
                <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${readinessBadgeClass(patient.pam_level)}`}>
                  {readinessFullText(patient.pam_level)}
                </span>
              </HealthRow>
              {patient.pam_score != null && (
                <HealthRow label="PAM Score"><span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-purple-100 text-purple-800 border border-purple-300">{patient.pam_score}</span></HealthRow>
              )}
              {patient.zone && (
                <HealthRow label="PROMS Zone">
                  <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold shadow-sm ${zoneBadgeClass(patient.zone)}`}>{patient.zone}</span>
                </HealthRow>
              )}
              {patient.current_weight != null && (
                <HealthRow label="น้ำหนัก"><span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-800 border border-blue-300">{patient.current_weight} กก.</span></HealthRow>
              )}
              {patient.height != null && (
                <HealthRow label="ส่วนสูง"><span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-800 border border-blue-300">{patient.height} ซม.</span></HealthRow>
              )}
              {patient.bmi != null && (
                <HealthRow label="BMI"><span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300">{patient.bmi}</span></HealthRow>
              )}
              {patient.waist_circumference != null && (
                <HealthRow label="รอบเอว"><span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-300">{patient.waist_circumference} ซม.</span></HealthRow>
              )}
              {patient.blood_sugar != null && (
                <HealthRow label="น้ำตาลในเลือด"><span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-300">{patient.blood_sugar} mg/dL</span></HealthRow>
              )}
              {patient.hba1c_level != null && (
                <HealthRow label="HbA1c"><span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800 border border-rose-300">{patient.hba1c_level}%</span></HealthRow>
              )}
              {patient.diabetes_type && (
                <HealthRow label="ประเภทเบาหวาน"><span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-gray-100 text-gray-700 border border-gray-300">{patient.diabetes_type}</span></HealthRow>
              )}
              {patient.diabetes_duration_years != null && (
                <HealthRow label="เป็นเบาหวานมา"><span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-gray-100 text-gray-700 border border-gray-300">{patient.diabetes_duration_years} ปี</span></HealthRow>
              )}
              {patient.diagnosis_date && (
                <HealthRow label="วันที่วินิจฉัย"><span className="text-gray-700 text-xs font-bold">{formatThaiDate(patient.diagnosis_date)}</span></HealthRow>
              )}
              {patient.program_start_date && (
                <HealthRow label="เริ่มโปรแกรม"><span className="text-gray-700 text-xs font-bold">{formatThaiDate(patient.program_start_date)}</span></HealthRow>
              )}
              {patient.last_visit_date && (
                <HealthRow label="มาล่าสุด" last><span className="text-gray-700 text-xs font-bold">{formatThaiDate(patient.last_visit_date)}</span></HealthRow>
              )}
            </div>
          </div>
        </div>

        {/* ยา / ภาวะแทรกซ้อน / หมายเหตุ */}
        {(medications.length > 0 || complications.length > 0 || patient.notes) && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
              <h2 className="text-base font-bold text-gray-800 mb-3 flex items-center gap-2">
                <span className="w-8 h-8 bg-blue-500 rounded-lg flex items-center justify-center shadow-sm"><Pill className="w-4 h-4 text-white" /></span>
                ยาที่ใช้ปัจจุบัน
              </h2>
              {medications.length > 0 ? (
                <ul className="space-y-1.5 text-sm text-gray-700">
                  {medications.map((m, i) => (
                    <li key={i} className="bg-blue-50 border border-blue-200 rounded-lg px-3 py-1.5">{m}</li>
                  ))}
                </ul>
              ) : <p className="text-sm text-gray-400">-</p>}
            </div>
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
              <h2 className="text-base font-bold text-gray-800 mb-3 flex items-center gap-2">
                <span className="w-8 h-8 bg-rose-500 rounded-lg flex items-center justify-center shadow-sm"><Stethoscope className="w-4 h-4 text-white" /></span>
                ภาวะแทรกซ้อน
              </h2>
              {complications.length > 0 ? (
                <ul className="space-y-1.5 text-sm text-gray-700">
                  {complications.map((c, i) => (
                    <li key={i} className="bg-rose-50 border border-rose-200 rounded-lg px-3 py-1.5">{c}</li>
                  ))}
                </ul>
              ) : <p className="text-sm text-gray-400">-</p>}
            </div>
            <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
              <h2 className="text-base font-bold text-gray-800 mb-3 flex items-center gap-2">
                <span className="w-8 h-8 bg-amber-500 rounded-lg flex items-center justify-center shadow-sm"><StickyNote className="w-4 h-4 text-white" /></span>
                หมายเหตุ
              </h2>
              <p className="text-sm text-gray-700 whitespace-pre-wrap bg-amber-50 border border-amber-200 rounded-lg p-3">{patient.notes || '-'}</p>
            </div>
          </div>
        )}

        {/* โรงพยาบาลและโค้ช */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
            <h2 className="text-base font-bold text-gray-800 mb-3 flex items-center gap-2">
              <span className="w-8 h-8 bg-teal-500 rounded-lg flex items-center justify-center shadow-sm"><Hospital className="w-4 h-4 text-white" /></span>
              โรงพยาบาล
            </h2>
            {patient.hospitals ? (
              <div className="bg-teal-50 border border-teal-200 rounded-lg p-4">
                <p className="font-semibold text-gray-800">{patient.hospitals.name}</p>
                <div className="flex items-center gap-2 mt-2">
                  {patient.hospitals.type === 'main' ? (
                    <span className="px-2.5 py-0.5 bg-blue-100 text-blue-800 border border-blue-300 rounded-full text-xs font-bold">🏢 แม่ข่าย</span>
                  ) : (
                    <span className="px-2.5 py-0.5 bg-green-100 text-green-800 border border-green-300 rounded-full text-xs font-bold">🏥 ลูกข่าย</span>
                  )}
                </div>
              </div>
            ) : <p className="text-gray-500 text-sm">ไม่ระบุโรงพยาบาล</p>}
          </div>
          <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6">
            <h2 className="text-base font-bold text-gray-800 mb-3 flex items-center gap-2">
              <span className="w-8 h-8 bg-purple-500 rounded-lg flex items-center justify-center shadow-sm"><UserCheck className="w-4 h-4 text-white" /></span>
              โค้ชผู้ดูแล
            </h2>
            <div className="bg-purple-50 border border-purple-200 rounded-lg p-4">
              <p className="font-semibold text-gray-800">{patient.coach_name || '-'}</p>
              {patient.coach_id && (
                <button onClick={() => router.push(`/admin/staff?user_id=${patient.coach_id}`)}
                  className="mt-2 text-sm text-purple-700 font-semibold hover:underline">ดูโปรไฟล์โค้ช →</button>
              )}
            </div>
          </div>
        </div>

        {/* Metadata */}
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <h3 className="text-sm font-semibold text-gray-700 mb-3">ข้อมูลระบบ</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
            <div className="bg-gray-50 rounded-lg p-3 border border-gray-200">
              <p className="text-[11px] text-gray-500">ID</p>
              <p className="font-mono text-xs text-gray-700 break-all">{patient.id}</p>
            </div>
            <div className="bg-gray-50 rounded-lg p-3 border border-gray-200">
              <p className="text-[11px] text-gray-500">สถานะ</p>
              <p className={`font-semibold ${patient.is_active ? 'text-green-600' : 'text-red-600'}`}>
                {patient.is_active ? '✅ เปิดใช้งาน' : '❌ ปิดใช้งาน'}
              </p>
            </div>
            <div className="bg-gray-50 rounded-lg p-3 border border-gray-200">
              <p className="text-[11px] text-gray-500">วันที่สร้าง</p>
              <p className="text-gray-700">{patient.created_at ? formatThaiDate(patient.created_at) : '-'}</p>
            </div>
            <div className="bg-gray-50 rounded-lg p-3 border border-gray-200">
              <p className="text-[11px] text-gray-500">อัปเดตล่าสุด</p>
              <p className="text-gray-700">{patient.updated_at ? formatThaiDate(patient.updated_at) : '-'}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// 🎁 Default Export
// ============================================================
export default function PatientDetailPage() {
  return (
    <PatientErrorBoundary>
      <Suspense fallback={
        <div className="min-h-screen flex items-center justify-center bg-gray-50">
          <Loader2 className="w-12 h-12 animate-spin text-blue-500" />
        </div>
      }>
        <PatientDetailContent />
      </Suspense>
    </PatientErrorBoundary>
  );
}