// app/admin/patients/[id]/page.tsx
// ✅ v6 — 26 ธ.ค. 2569: Visual Upgrade — ปรับสี/ความสวยงามทั้งหน้า
//    - Header gradient + avatar + badge โปร่งแสง
//    - Stats/Quick links แบบ gradient + hover lift
//    - การ์ดมีแถบสีด้านบน + ช่องข้อมูลเป็นกล่องสีอ่อน (ไม่โล้น)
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
        <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-indigo-50 to-purple-50">
          <div className="text-center max-w-lg p-8 bg-white rounded-2xl shadow-xl border border-red-100">
            <AlertCircle className="w-14 h-14 mx-auto mb-4 text-red-300" />
            <h2 className="text-xl font-bold text-gray-800 mb-2">หน้ารายละเอียดเกิดข้อผิดพลาด</h2>
            <p className="text-xs font-mono text-red-600 bg-red-50 p-2 rounded mb-4 break-all">{this.state.msg}</p>
            <button onClick={() => this.setState({ hasError: false, msg: '' })}
              className="px-5 py-2 bg-gradient-to-r from-indigo-500 to-purple-500 text-white rounded-lg hover:from-indigo-600 hover:to-purple-600 shadow">ลองใหม่อีกครั้ง</button>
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

// ✅ v6: กล่องข้อมูลสีอ่อน (กันหน้าโล้น)
function InfoBox({ label, tint = 'bg-slate-50 border-slate-100', children }: { label: string; tint?: string; children: ReactNode }) {
  return (
    <div className={`${tint} rounded-xl p-3 border`}>
      <p className="text-[11px] font-medium text-gray-500 mb-1">{label}</p>
      <div className="font-semibold text-gray-800 text-sm flex items-center gap-1.5 flex-wrap">{children}</div>
    </div>
  );
}

// ✅ v6: แถวสุขภาพ — ค่าเป็น pill สี
function HealthRow({ label, children, last = false }: { label: string; children: ReactNode; last?: boolean }) {
  return (
    <div className={`flex justify-between items-center py-2.5 ${last ? '' : 'border-b border-rose-100/70'}`}>
      <span className="text-sm text-gray-600">{label}</span>
      <span className="font-bold text-sm">{children}</span>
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

  // ✅ v6: ลิงก์ด่วนแบบ gradient (คง href เดิม รวม dream ?from=patient)
  const quickLinks = [
    { icon: <Route className="w-5 h-5" />, label: 'Care Pathway', href: `/admin/patients/${patientId}/care-pathway`, grad: 'from-indigo-500 to-purple-600' },
    { icon: <ClipboardCheck className="w-5 h-5" />, label: 'แบบประเมิน', href: `/admin/screening?patient_id=${patientId}`, grad: 'from-purple-500 to-fuchsia-600' },
    { icon: <Users className="w-5 h-5" />, label: 'รู้จักชีวิต', href: `/admin/patients/${patientId}/lifestyle?from=patient`, grad: 'from-teal-500 to-emerald-600' },
    { icon: <Target className="w-5 h-5" />, label: 'เป้าหมาย', href: `/admin/patients/${patientId}/goals`, grad: 'from-green-500 to-emerald-600' },
    { icon: <Sparkles className="w-5 h-5" />, label: 'ความฝัน', href: `/admin/patients/${patientId}/dream?from=patient`, grad: 'from-pink-500 to-rose-600' },
    { icon: <Activity className="w-5 h-5" />, label: 'ชีวิต 1 วัน', href: `/admin/patients/${patientId}/oneday`, grad: 'from-cyan-500 to-blue-600' },
    { icon: <Clock className="w-5 h-5" />, label: 'นัดหมาย', href: `/admin/patients/${patientId}/appointments`, grad: 'from-orange-500 to-red-500' },
    { icon: <History className="w-5 h-5" />, label: 'ประวัติติดตาม', href: `/admin/patients/${patientId}/followup-history`, grad: 'from-blue-500 to-indigo-600' },
    { icon: <FileText className="w-5 h-5" />, label: 'ระเบียน PDF', href: `/admin/reports/patient-record/${patientId}`, grad: 'from-rose-500 to-red-600' },
  ];

  // ✅ v6: stats แบบ gradient
  const statCards = [
    { label: 'แบบประเมิน', value: stats.screenings, icon: <ClipboardCheck className="w-5 h-5 text-white" />, grad: 'from-purple-500 to-fuchsia-500', text: 'text-purple-600', ring: 'border-purple-100' },
    { label: 'ติดตามผล', value: stats.followups, icon: <History className="w-5 h-5 text-white" />, grad: 'from-blue-500 to-indigo-500', text: 'text-blue-600', ring: 'border-blue-100' },
    { label: 'เป้าหมาย', value: stats.goals, icon: <Target className="w-5 h-5 text-white" />, grad: 'from-green-500 to-emerald-500', text: 'text-green-600', ring: 'border-green-100' },
    { label: 'ความฝัน', value: stats.dreams, icon: <Sparkles className="w-5 h-5 text-white" />, grad: 'from-pink-500 to-rose-500', text: 'text-pink-600', ring: 'border-pink-100' },
    { label: 'บันทึกกิจกรรม', value: stats.records, icon: <Activity className="w-5 h-5 text-white" />, grad: 'from-cyan-500 to-sky-500', text: 'text-cyan-600', ring: 'border-cyan-100' },
    { label: 'นัดหมาย', value: stats.appointments, icon: <Clock className="w-5 h-5 text-white" />, grad: 'from-orange-500 to-amber-500', text: 'text-orange-600', ring: 'border-orange-100' },
  ];

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-indigo-50 via-white to-purple-50">
        <div className="text-center">
          <Loader2 className="w-12 h-12 animate-spin text-purple-500 mx-auto mb-4" />
          <p className="text-gray-600">กำลังโหลดข้อมูลผู้รับบริการ...</p>
        </div>
      </div>
    );
  }

  if (errorState !== 'none' || !patient) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-indigo-50 via-white to-purple-50">
        <div className="text-center max-w-lg bg-white rounded-2xl shadow-xl p-8 border border-red-100">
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
          <button onClick={handleBack} className="px-6 py-2 bg-gradient-to-r from-indigo-500 to-purple-500 text-white rounded-lg hover:from-indigo-600 hover:to-purple-600 shadow">กลับ</button>
        </div>
      </div>
    );
  }

  const initials = `${patient.first_name?.[0] || ''}${patient.last_name?.[0] || ''}` || '?';

  return (
    <div className="min-h-screen bg-gradient-to-br from-indigo-50 via-white to-purple-50 pb-12">
      {/* ✅ v6: Header gradient */}
      <div className="bg-gradient-to-r from-indigo-600 via-purple-600 to-pink-500 shadow-lg">
        <div className="max-w-7xl mx-auto px-4 py-6">
          <button onClick={handleBack} className="flex items-center gap-2 text-white/80 hover:text-white mb-4 text-sm">
            <ArrowLeft className="w-4 h-4" />
            {fromParam === 'appointments' ? 'กลับหน้าดูนัดหมาย' : fromParam === 'care-pathway' || fromParam === 'care-pathway-dashboard' ? 'กลับภาพรวม Care Pathway' : 'กลับรายการผู้รับบริการ'}
          </button>
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-2xl bg-white/20 backdrop-blur-sm border border-white/30 flex items-center justify-center text-2xl font-bold text-white shadow-inner">
                {initials}
              </div>
              <div>
                <h1 className="text-2xl md:text-3xl font-bold text-white mb-1.5 drop-shadow-sm">
                  {patient.first_name} {patient.last_name}
                </h1>
                <div className="flex items-center gap-2 flex-wrap text-xs">
                  <span className="px-2.5 py-1 bg-white/20 backdrop-blur-sm rounded-full text-white font-medium border border-white/20">
                    HN: {patient.hospital_number || '-'}
                  </span>
                  <span className={`px-2.5 py-1 rounded-full font-bold ${readinessBadgeClass(patient.pam_level)}`}>
                    {readinessBadgeText(patient.pam_level)}
                  </span>
                  {patient.zone && (
                    <span className="px-2.5 py-1 bg-white/20 backdrop-blur-sm rounded-full text-white font-medium border border-white/20">
                      {patient.zone}
                    </span>
                  )}
                  {userHospital && (
                    <span className="px-2.5 py-1 bg-white/20 backdrop-blur-sm rounded-full text-white font-medium border border-white/20">
                      🏥 {userHospital.name}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => router.push(`/admin/patients/${patientId}/edit`)}
                className="flex items-center gap-2 px-4 py-2 bg-white text-emerald-700 rounded-xl hover:bg-emerald-50 font-semibold text-sm shadow-md">
                <Edit className="w-4 h-4" /> แก้ไข
              </button>
              <button onClick={handleLogout}
                className="flex items-center gap-2 px-4 py-2 bg-white/15 border border-white/30 text-white rounded-xl hover:bg-white/25 font-semibold text-sm backdrop-blur-sm">
                <LogOut className="w-4 h-4" /> ออกจากระบบ
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-8 space-y-6">
        {/* ✅ v6: Stats gradient */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          {statCards.map((s, i) => (
            <div key={i} className={`bg-white rounded-2xl shadow-sm border ${s.ring} p-4 flex items-center gap-3 hover:shadow-md hover:-translate-y-0.5 transition-all`}>
              <div className={`w-11 h-11 bg-gradient-to-br ${s.grad} rounded-xl flex items-center justify-center shadow-md shrink-0`}>
                {s.icon}
              </div>
              <div>
                <p className="text-[11px] text-gray-500">{s.label}</p>
                <p className={`text-2xl font-bold ${s.text}`}>{s.value}</p>
              </div>
            </div>
          ))}
        </div>

        {/* ✅ v6: Quick Links gradient 3x3 */}
        <div className="bg-white rounded-2xl shadow-sm border border-indigo-100 p-6">
          <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
            <span className="w-8 h-8 bg-gradient-to-br from-amber-400 to-orange-500 rounded-lg flex items-center justify-center text-white shadow">⚡</span>
            ลิงก์ด่วน
          </h2>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            {quickLinks.map((link, i) => (
              <button key={i} onClick={() => router.push(link.href)}
                className={`bg-gradient-to-br ${link.grad} text-white rounded-xl p-4 flex items-center gap-3 shadow-md hover:shadow-lg hover:-translate-y-0.5 transition-all`}>
                <span className="w-10 h-10 bg-white/20 rounded-lg flex items-center justify-center shrink-0 border border-white/20">
                  {link.icon}
                </span>
                <span className="text-sm font-bold text-left">{link.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* ✅ v6: ข้อมูลส่วนตัว — กล่องสีอ่อน */}
          <div className="lg:col-span-2 bg-white rounded-2xl shadow-sm border border-blue-100 overflow-hidden">
            <div className="h-1.5 bg-gradient-to-r from-blue-500 to-cyan-400"></div>
            <div className="p-6">
              <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
                <span className="w-8 h-8 bg-gradient-to-br from-blue-500 to-cyan-500 rounded-lg flex items-center justify-center shadow"><User className="w-4 h-4 text-white" /></span>
                ข้อมูลส่วนตัว
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <InfoBox label="ชื่อ-นามสกุล" tint="bg-blue-50/60 border-blue-100">{patient.first_name} {patient.last_name}</InfoBox>
                <InfoBox label="HN (Hospital Number)" tint="bg-blue-50/60 border-blue-100"><span className="font-mono">{patient.hospital_number || '-'}</span></InfoBox>
                {patient.id_card && (
                  <InfoBox label="เลขบัตรประชาชน" tint="bg-slate-50 border-slate-100"><span className="font-mono">{patient.id_card}</span></InfoBox>
                )}
                {patient.phone && (
                  <InfoBox label="โทรศัพท์" tint="bg-slate-50 border-slate-100"><Phone className="w-4 h-4 text-blue-500" /> {patient.phone}</InfoBox>
                )}
                {patient.email && (
                  <InfoBox label="อีเมล" tint="bg-slate-50 border-slate-100"><Mail className="w-4 h-4 text-blue-500" /> {patient.email}</InfoBox>
                )}
                {patient.birth_date && (
                  <InfoBox label="วันเกิด" tint="bg-slate-50 border-slate-100"><Calendar className="w-4 h-4 text-blue-500" /> {formatThaiDate(patient.birth_date)}</InfoBox>
                )}
                {patient.age != null && (
                  <InfoBox label="อายุ" tint="bg-slate-50 border-slate-100">{patient.age} ปี</InfoBox>
                )}
                {patient.gender && (
                  <InfoBox label="เพศ" tint="bg-slate-50 border-slate-100">{patient.gender === 'female' ? 'หญิง' : patient.gender === 'male' ? 'ชาย' : patient.gender}</InfoBox>
                )}
                {patient.occupation && (
                  <InfoBox label="อาชีพ" tint="bg-slate-50 border-slate-100"><Briefcase className="w-4 h-4 text-blue-500" /> {patient.occupation}</InfoBox>
                )}
                {patient.education_level && (
                  <InfoBox label="ระดับการศึกษา" tint="bg-slate-50 border-slate-100"><GraduationCap className="w-4 h-4 text-blue-500" /> {patient.education_level}</InfoBox>
                )}
                {fullAddress && (
                  <div className="md:col-span-2">
                    <InfoBox label="ที่อยู่" tint="bg-cyan-50/60 border-cyan-100">
                      <MapPin className="w-4 h-4 text-cyan-600 shrink-0" /> <span className="font-medium">{fullAddress}</span>
                    </InfoBox>
                  </div>
                )}
              </div>

              {(patient.emergency_contact_name || patient.emergency_contact_phone) && (
                <div className="mt-4 bg-gradient-to-br from-red-50 to-orange-50 border border-red-100 rounded-xl p-4">
                  <h3 className="text-sm font-bold text-red-700 mb-3 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4" /> ผู้ติดต่อฉุกเฉิน
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
                    <div className="bg-white/70 rounded-lg p-2.5">
                      <p className="text-[11px] text-gray-500">ชื่อ</p>
                      <p className="font-semibold text-gray-800">{patient.emergency_contact_name || '-'}</p>
                    </div>
                    <div className="bg-white/70 rounded-lg p-2.5">
                      <p className="text-[11px] text-gray-500">ความสัมพันธ์</p>
                      <p className="font-semibold text-gray-800">{patient.emergency_contact_relationship || '-'}</p>
                    </div>
                    <div className="bg-white/70 rounded-lg p-2.5">
                      <p className="text-[11px] text-gray-500">โทรศัพท์</p>
                      <p className="font-semibold text-gray-800">{patient.emergency_contact_phone || '-'}</p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* ✅ v6: ข้อมูลสุขภาพ — pill สี */}
          <div className="bg-white rounded-2xl shadow-sm border border-rose-100 overflow-hidden">
            <div className="h-1.5 bg-gradient-to-r from-rose-500 to-orange-400"></div>
            <div className="p-6">
              <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
                <span className="w-8 h-8 bg-gradient-to-br from-rose-500 to-orange-500 rounded-lg flex items-center justify-center shadow"><Heart className="w-4 h-4 text-white" /></span>
                ข้อมูลสุขภาพ
              </h2>
              <div>
                <HealthRow label="ระดับความพร้อม">
                  <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${readinessBadgeClass(patient.pam_level)}`}>
                    {readinessFullText(patient.pam_level)}
                  </span>
                </HealthRow>
                {patient.pam_score != null && (
                  <HealthRow label="PAM Score"><span className="px-2.5 py-1 bg-purple-100 text-purple-700 rounded-full text-xs font-bold">{patient.pam_score}</span></HealthRow>
                )}
                {patient.zone && (
                  <HealthRow label="PROMS Zone">
                    <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${
                      patient.zone === 'Red Zone' ? 'bg-red-100 text-red-700' :
                      patient.zone === 'Yellow Zone' ? 'bg-yellow-100 text-yellow-700' :
                      'bg-green-100 text-green-700'
                    }`}>{patient.zone}</span>
                  </HealthRow>
                )}
                {patient.current_weight != null && (
                  <HealthRow label="น้ำหนัก"><span className="px-2.5 py-1 bg-blue-100 text-blue-700 rounded-full text-xs font-bold">{patient.current_weight} กก.</span></HealthRow>
                )}
                {patient.height != null && (
                  <HealthRow label="ส่วนสูง"><span className="px-2.5 py-1 bg-blue-100 text-blue-700 rounded-full text-xs font-bold">{patient.height} ซม.</span></HealthRow>
                )}
                {patient.bmi != null && (
                  <HealthRow label="BMI"><span className="px-2.5 py-1 bg-amber-100 text-amber-700 rounded-full text-xs font-bold">{patient.bmi}</span></HealthRow>
                )}
                {patient.waist_circumference != null && (
                  <HealthRow label="รอบเอว"><span className="px-2.5 py-1 bg-amber-100 text-amber-700 rounded-full text-xs font-bold">{patient.waist_circumference} ซม.</span></HealthRow>
                )}
                {patient.blood_sugar != null && (
                  <HealthRow label="น้ำตาลในเลือด"><span className="px-2.5 py-1 bg-rose-100 text-rose-700 rounded-full text-xs font-bold">{patient.blood_sugar} mg/dL</span></HealthRow>
                )}
                {patient.hba1c_level != null && (
                  <HealthRow label="HbA1c"><span className="px-2.5 py-1 bg-rose-100 text-rose-700 rounded-full text-xs font-bold">{patient.hba1c_level}%</span></HealthRow>
                )}
                {patient.diabetes_type && (
                  <HealthRow label="ประเภทเบาหวาน"><span className="px-2.5 py-1 bg-slate-100 text-slate-700 rounded-full text-xs font-bold">{patient.diabetes_type}</span></HealthRow>
                )}
                {patient.diabetes_duration_years != null && (
                  <HealthRow label="เป็นเบาหวานมา"><span className="px-2.5 py-1 bg-slate-100 text-slate-700 rounded-full text-xs font-bold">{patient.diabetes_duration_years} ปี</span></HealthRow>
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
        </div>

        {/* ✅ v6: ยา / ภาวะแทรกซ้อน / หมายเหตุ — การ์ดสี */}
        {(medications.length > 0 || complications.length > 0 || patient.notes) && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-white rounded-2xl shadow-sm border border-blue-100 overflow-hidden">
              <div className="h-1.5 bg-gradient-to-r from-blue-500 to-indigo-400"></div>
              <div className="p-6">
                <h2 className="text-base font-bold text-gray-800 mb-3 flex items-center gap-2">
                  <span className="w-8 h-8 bg-gradient-to-br from-blue-500 to-indigo-500 rounded-lg flex items-center justify-center shadow"><Pill className="w-4 h-4 text-white" /></span>
                  ยาที่ใช้ปัจจุบัน
                </h2>
                {medications.length > 0 ? (
                  <ul className="space-y-1.5 text-sm text-gray-700">
                    {medications.map((m, i) => (
                      <li key={i} className="bg-blue-50/60 border border-blue-100 rounded-lg px-3 py-1.5">{m}</li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-gray-400">-</p>}
              </div>
            </div>
            <div className="bg-white rounded-2xl shadow-sm border border-red-100 overflow-hidden">
              <div className="h-1.5 bg-gradient-to-r from-red-500 to-rose-400"></div>
              <div className="p-6">
                <h2 className="text-base font-bold text-gray-800 mb-3 flex items-center gap-2">
                  <span className="w-8 h-8 bg-gradient-to-br from-red-500 to-rose-500 rounded-lg flex items-center justify-center shadow"><Stethoscope className="w-4 h-4 text-white" /></span>
                  ภาวะแทรกซ้อน
                </h2>
                {complications.length > 0 ? (
                  <ul className="space-y-1.5 text-sm text-gray-700">
                    {complications.map((c, i) => (
                      <li key={i} className="bg-red-50/60 border border-red-100 rounded-lg px-3 py-1.5">{c}</li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-gray-400">-</p>}
              </div>
            </div>
            <div className="bg-white rounded-2xl shadow-sm border border-amber-100 overflow-hidden">
              <div className="h-1.5 bg-gradient-to-r from-amber-400 to-yellow-400"></div>
              <div className="p-6">
                <h2 className="text-base font-bold text-gray-800 mb-3 flex items-center gap-2">
                  <span className="w-8 h-8 bg-gradient-to-br from-amber-400 to-yellow-500 rounded-lg flex items-center justify-center shadow"><StickyNote className="w-4 h-4 text-white" /></span>
                  หมายเหตุ
                </h2>
                <p className="text-sm text-gray-700 whitespace-pre-wrap bg-amber-50/60 border border-amber-100 rounded-lg p-3">{patient.notes || '-'}</p>
              </div>
            </div>
          </div>
        )}

        {/* ✅ v6: โรงพยาบาลและโค้ช */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl shadow-sm border border-teal-100 overflow-hidden">
            <div className="h-1.5 bg-gradient-to-r from-teal-500 to-emerald-400"></div>
            <div className="p-6">
              <h2 className="text-base font-bold text-gray-800 mb-3 flex items-center gap-2">
                <span className="w-8 h-8 bg-gradient-to-br from-teal-500 to-emerald-500 rounded-lg flex items-center justify-center shadow"><Hospital className="w-4 h-4 text-white" /></span>
                โรงพยาบาล
              </h2>
              {patient.hospitals ? (
                <div className="bg-teal-50/60 border border-teal-100 rounded-xl p-4">
                  <p className="font-semibold text-gray-800 text-lg">{patient.hospitals.name}</p>
                  <div className="flex items-center gap-2 mt-2">
                    {patient.hospitals.type === 'main' ? (
                      <span className="px-2.5 py-1 bg-blue-100 text-blue-700 rounded-full text-xs font-bold">🏢 แม่ข่าย</span>
                    ) : (
                      <span className="px-2.5 py-1 bg-green-100 text-green-700 rounded-full text-xs font-bold">🏥 ลูกข่าย</span>
                    )}
                  </div>
                </div>
              ) : <p className="text-gray-500 text-sm">ไม่ระบุโรงพยาบาล</p>}
            </div>
          </div>
          <div className="bg-white rounded-2xl shadow-sm border border-purple-100 overflow-hidden">
            <div className="h-1.5 bg-gradient-to-r from-purple-500 to-fuchsia-400"></div>
            <div className="p-6">
              <h2 className="text-base font-bold text-gray-800 mb-3 flex items-center gap-2">
                <span className="w-8 h-8 bg-gradient-to-br from-purple-500 to-fuchsia-500 rounded-lg flex items-center justify-center shadow"><UserCheck className="w-4 h-4 text-white" /></span>
                โค้ชผู้ดูแล
              </h2>
              <div className="bg-purple-50/60 border border-purple-100 rounded-xl p-4">
                <p className="font-semibold text-gray-800 text-lg">{patient.coach_name || '-'}</p>
                {patient.coach_id && (
                  <button onClick={() => router.push(`/admin/staff?user_id=${patient.coach_id}`)}
                    className="mt-2 text-sm text-purple-600 font-semibold hover:underline">ดูโปรไฟล์โค้ช →</button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Metadata */}
        <div className="bg-white/70 backdrop-blur-sm rounded-2xl border border-slate-200 p-6">
          <h3 className="text-sm font-semibold text-gray-700 mb-3">ข้อมูลระบบ</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
            <div className="bg-slate-50 rounded-lg p-3">
              <p className="text-[11px] text-gray-500">ID</p>
              <p className="font-mono text-xs text-gray-700 break-all">{patient.id}</p>
            </div>
            <div className="bg-slate-50 rounded-lg p-3">
              <p className="text-[11px] text-gray-500">สถานะ</p>
              <p className={`font-semibold ${patient.is_active ? 'text-green-600' : 'text-red-600'}`}>
                {patient.is_active ? '✅ เปิดใช้งาน' : '❌ ปิดใช้งาน'}
              </p>
            </div>
            <div className="bg-slate-50 rounded-lg p-3">
              <p className="text-[11px] text-gray-500">วันที่สร้าง</p>
              <p className="text-gray-700">{patient.created_at ? formatThaiDate(patient.created_at) : '-'}</p>
            </div>
            <div className="bg-slate-50 rounded-lg p-3">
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
        <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-indigo-50 via-white to-purple-50">
          <Loader2 className="w-12 h-12 animate-spin text-purple-500" />
        </div>
      }>
        <PatientDetailContent />
      </Suspense>
    </PatientErrorBoundary>
  );
}