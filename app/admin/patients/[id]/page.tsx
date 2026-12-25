// app/admin/patients/[id]/page.tsx
// ✅ v5 — 25 ธ.ค. 2569: ใช้คอลัมน์จริงตาม schema profiles (ยืนยันจาก information_schema)
//    - ที่อยู่: address_line1 + house_number + village_no + village_name + soi + road
//              + subdistrict + district + province + postal_code
//    - id_card ดึงจากตาราง users (profiles ไม่มี)
//    - เพิ่มส่วน: ผู้ติดต่อฉุกเฉิน / อาชีพ-การศึกษา / ข้อมูลเบาหวานเพิ่มเติม / หมายเหตุ / ยา-ภาวะแทรกซ้อน
//    - คง ErrorBoundary + import ครบ + Promise.allSettled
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
          <div className="text-center max-w-lg p-8 bg-white rounded-xl shadow-lg border border-red-100">
            <AlertCircle className="w-14 h-14 mx-auto mb-4 text-red-300" />
            <h2 className="text-xl font-bold text-gray-800 mb-2">หน้ารายละเอียดเกิดข้อผิดพลาด</h2>
            <p className="text-xs font-mono text-red-600 bg-red-50 p-2 rounded mb-4 break-all">{this.state.msg}</p>
            <button onClick={() => this.setState({ hasError: false, msg: '' })}
              className="px-5 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600">ลองใหม่อีกครั้ง</button>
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
// ✅ v5: แปลง jsonb (ยา/ภาวะแทรกซ้อน) เป็นรายการข้อความแบบปลอดภัย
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

// ============================================================
// 🧩 Types — ตรง schema จริง
// ============================================================
interface Patient {
  id: string;
  first_name?: string; last_name?: string;
  hospital_number?: string; id_card?: string;
  phone?: string; email?: string;
  birth_date?: string; age?: number; gender?: string;
  // ที่อยู่ (คอลัมน์จริง)
  address_line1?: string; house_number?: string; soi?: string; road?: string;
  village_no?: string; village_name?: string;
  subdistrict?: string; district?: string; province?: string; postal_code?: string;
  // สุขภาพ
  pam_level?: string; pam_score?: number; zone?: string;
  current_weight?: number; height?: number; bmi?: number; waist_circumference?: number;
  blood_sugar?: number; hba1c_level?: number; diabetes_type?: string;
  diabetes_duration_years?: number; diagnosis_date?: string;
  program_start_date?: string; last_visit_date?: string;
  current_medications?: any; complications?: any; notes?: string;
  // อื่นๆ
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

  // ✅ v5: ประกอบที่อยู่จากคอลัมน์จริง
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

  const quickLinks = [
    { icon: <Route className="w-5 h-5" />, label: 'Care Pathway', href: `/admin/patients/${patientId}/care-pathway`, bg: 'bg-indigo-50', text: 'text-indigo-700' },
    { icon: <ClipboardCheck className="w-5 h-5" />, label: 'แบบประเมิน', href: `/admin/screening?patient_id=${patientId}`, bg: 'bg-purple-50', text: 'text-purple-700' },
    { icon: <Users className="w-5 h-5" />, label: 'รู้จักชีวิต', href: `/admin/patients/${patientId}/lifestyle?from=patient`, bg: 'bg-teal-50', text: 'text-teal-700' },
    { icon: <Target className="w-5 h-5" />, label: 'เป้าหมาย', href: `/admin/patients/${patientId}/goals`, bg: 'bg-green-50', text: 'text-green-700' },
    { icon: <Sparkles className="w-5 h-5" />, label: 'ความฝัน', href: `/admin/patients/${patientId}/dream`, bg: 'bg-pink-50', text: 'text-pink-700' },
    { icon: <Activity className="w-5 h-5" />, label: 'ชีวิต 1 วัน', href: `/admin/patients/${patientId}/oneday`, bg: 'bg-cyan-50', text: 'text-cyan-700' },
    { icon: <Clock className="w-5 h-5" />, label: 'นัดหมาย', href: `/admin/patients/${patientId}/appointments`, bg: 'bg-orange-50', text: 'text-orange-700' },
    { icon: <History className="w-5 h-5" />, label: 'ประวัติติดตาม', href: `/admin/patients/${patientId}/followup-history`, bg: 'bg-blue-50', text: 'text-blue-700' },
    { icon: <FileText className="w-5 h-5" />, label: 'ระเบียน PDF', href: `/admin/reports/patient-record/${patientId}`, bg: 'bg-red-50', text: 'text-red-700' },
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
          <button onClick={handleBack} className="px-6 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600">กลับ</button>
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
            {fromParam === 'appointments' ? 'กลับหน้าดูนัดหมาย' : fromParam === 'care-pathway' || fromParam === 'care-pathway-dashboard' ? 'กลับภาพรวม Care Pathway' : 'กลับรายการผู้รับบริการ'}
          </button>
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div>
              <h1 className="text-3xl font-bold text-gray-800 mb-2">📋 รายละเอียดผู้รับบริการ</h1>
              <p className="text-gray-600">
                {patient.first_name} {patient.last_name} | HN: {patient.hospital_number || '-'} |{' '}
                <span className={`px-2 py-0.5 rounded-full text-sm font-semibold ${readinessBadgeClass(patient.pam_level)}`}>
                  ระดับความพร้อม: {readinessBadgeText(patient.pam_level)}
                </span>
              </p>
            </div>
            <div className="flex items-center gap-3">
              {userHospital && (
                <div className="text-right bg-blue-50 px-4 py-3 rounded-xl border border-blue-200">
                  <p className="font-semibold text-gray-800 text-sm">{user?.full_name_th || '-'}</p>
                  <p className="text-xs text-gray-500">{userHospital.name}</p>
                </div>
              )}
              <button onClick={() => router.push(`/admin/patients/${patientId}/edit`)} className="flex items-center gap-2 px-4 py-2 bg-green-500 text-white rounded-lg hover:bg-green-600">
                <Edit className="w-4 h-4" /> แก้ไข
              </button>
              <button onClick={handleLogout} className="flex items-center gap-2 px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600">
                <LogOut className="w-4 h-4" /> ออกจากระบบ
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-8 space-y-6">
        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          <div className="bg-white rounded-xl shadow-sm border p-4 flex items-center gap-3">
            <div className="w-10 h-10 bg-purple-100 rounded-full flex items-center justify-center"><ClipboardCheck className="w-5 h-5 text-purple-600" /></div>
            <div><p className="text-xs text-gray-500">แบบประเมิน</p><p className="text-xl font-bold">{stats.screenings}</p></div>
          </div>
          <div className="bg-white rounded-xl shadow-sm border p-4 flex items-center gap-3">
            <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center"><History className="w-5 h-5 text-blue-600" /></div>
            <div><p className="text-xs text-gray-500">ติดตามผล</p><p className="text-xl font-bold">{stats.followups}</p></div>
          </div>
          <div className="bg-white rounded-xl shadow-sm border p-4 flex items-center gap-3">
            <div className="w-10 h-10 bg-green-100 rounded-full flex items-center justify-center"><Target className="w-5 h-5 text-green-600" /></div>
            <div><p className="text-xs text-gray-500">เป้าหมาย</p><p className="text-xl font-bold">{stats.goals}</p></div>
          </div>
          <div className="bg-white rounded-xl shadow-sm border p-4 flex items-center gap-3">
            <div className="w-10 h-10 bg-pink-100 rounded-full flex items-center justify-center"><Sparkles className="w-5 h-5 text-pink-600" /></div>
            <div><p className="text-xs text-gray-500">ความฝัน</p><p className="text-xl font-bold">{stats.dreams}</p></div>
          </div>
          <div className="bg-white rounded-xl shadow-sm border p-4 flex items-center gap-3">
            <div className="w-10 h-10 bg-cyan-100 rounded-full flex items-center justify-center"><Activity className="w-5 h-5 text-cyan-600" /></div>
            <div><p className="text-xs text-gray-500">บันทึกกิจกรรม</p><p className="text-xl font-bold">{stats.records}</p></div>
          </div>
          <div className="bg-white rounded-xl shadow-sm border p-4 flex items-center gap-3">
            <div className="w-10 h-10 bg-orange-100 rounded-full flex items-center justify-center"><Clock className="w-5 h-5 text-orange-600" /></div>
            <div><p className="text-xs text-gray-500">นัดหมาย</p><p className="text-xl font-bold">{stats.appointments}</p></div>
          </div>
        </div>

        {/* Quick Links */}
        <div className="bg-white rounded-xl shadow-sm border p-6">
          <h2 className="text-lg font-bold text-gray-800 mb-4">⚡ ลิงก์ด่วน</h2>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
            {quickLinks.map((link, i) => (
              <button key={i} onClick={() => router.push(link.href)}
                className={`${link.bg} ${link.text} rounded-xl p-4 flex flex-col items-center gap-2 hover:shadow-md transition-all border border-transparent hover:border-current`}>
                {link.icon}
                <span className="text-sm font-semibold">{link.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* ข้อมูลส่วนตัว */}
          <div className="lg:col-span-2 bg-white rounded-xl shadow-sm border p-6">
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
              {patient.age != null && (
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
              {patient.occupation && (
                <div>
                  <p className="text-xs text-gray-500">อาชีพ</p>
                  <p className="font-semibold text-gray-800 flex items-center gap-1"><Briefcase className="w-4 h-4" /> {patient.occupation}</p>
                </div>
              )}
              {patient.education_level && (
                <div>
                  <p className="text-xs text-gray-500">ระดับการศึกษา</p>
                  <p className="font-semibold text-gray-800 flex items-center gap-1"><GraduationCap className="w-4 h-4" /> {patient.education_level}</p>
                </div>
              )}
              {fullAddress && (
                <div className="md:col-span-2">
                  <p className="text-xs text-gray-500">ที่อยู่</p>
                  <p className="font-semibold text-gray-800 flex items-start gap-1">
                    <MapPin className="w-4 h-4 mt-0.5 shrink-0" /> {fullAddress}
                  </p>
                </div>
              )}
            </div>

            {/* ผู้ติดต่อฉุกเฉิน */}
            {(patient.emergency_contact_name || patient.emergency_contact_phone) && (
              <div className="mt-5 pt-4 border-t border-gray-100">
                <h3 className="text-sm font-bold text-gray-700 mb-2 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-red-500" /> ผู้ติดต่อฉุกเฉิน
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
                  <div>
                    <p className="text-xs text-gray-500">ชื่อ</p>
                    <p className="font-semibold text-gray-800">{patient.emergency_contact_name || '-'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">ความสัมพันธ์</p>
                    <p className="font-semibold text-gray-800">{patient.emergency_contact_relationship || '-'}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">โทรศัพท์</p>
                    <p className="font-semibold text-gray-800">{patient.emergency_contact_phone || '-'}</p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* ข้อมูลสุขภาพ */}
          <div className="bg-white rounded-xl shadow-sm border p-6">
            <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
              <Heart className="w-5 h-5 text-red-600" /> ข้อมูลสุขภาพ
            </h2>
            <div className="space-y-3">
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
              {patient.diabetes_type && (
                <div className="flex justify-between items-center py-2 border-b border-gray-100">
                  <span className="text-sm text-gray-600">ประเภทเบาหวาน</span>
                  <span className="font-bold text-gray-800">{patient.diabetes_type}</span>
                </div>
              )}
              {patient.diabetes_duration_years != null && (
                <div className="flex justify-between items-center py-2 border-b border-gray-100">
                  <span className="text-sm text-gray-600">เป็นเบาหวานมา</span>
                  <span className="font-bold text-gray-800">{patient.diabetes_duration_years} ปี</span>
                </div>
              )}
              {patient.diagnosis_date && (
                <div className="flex justify-between items-center py-2 border-b border-gray-100">
                  <span className="text-sm text-gray-600">วันที่วินิจฉัย</span>
                  <span className="font-bold text-gray-800">{formatThaiDate(patient.diagnosis_date)}</span>
                </div>
              )}
              {patient.program_start_date && (
                <div className="flex justify-between items-center py-2 border-b border-gray-100">
                  <span className="text-sm text-gray-600">เริ่มโปรแกรม</span>
                  <span className="font-bold text-gray-800">{formatThaiDate(patient.program_start_date)}</span>
                </div>
              )}
              {patient.last_visit_date && (
                <div className="flex justify-between items-center py-2">
                  <span className="text-sm text-gray-600">มาล่าสุด</span>
                  <span className="font-bold text-gray-800">{formatThaiDate(patient.last_visit_date)}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ยา / ภาวะแทรกซ้อน / หมายเหตุ */}
        {(medications.length > 0 || complications.length > 0 || patient.notes) && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-white rounded-xl shadow-sm border p-6">
              <h2 className="text-lg font-bold text-gray-800 mb-3 flex items-center gap-2">
                <Pill className="w-5 h-5 text-blue-600" /> ยาที่ใช้ปัจจุบัน
              </h2>
              {medications.length > 0 ? (
                <ul className="space-y-1 text-sm text-gray-700 list-disc list-inside">
                  {medications.map((m, i) => <li key={i}>{m}</li>)}
                </ul>
              ) : <p className="text-sm text-gray-400">-</p>}
            </div>
            <div className="bg-white rounded-xl shadow-sm border p-6">
              <h2 className="text-lg font-bold text-gray-800 mb-3 flex items-center gap-2">
                <Stethoscope className="w-5 h-5 text-red-600" /> ภาวะแทรกซ้อน
              </h2>
              {complications.length > 0 ? (
                <ul className="space-y-1 text-sm text-gray-700 list-disc list-inside">
                  {complications.map((c, i) => <li key={i}>{c}</li>)}
                </ul>
              ) : <p className="text-sm text-gray-400">-</p>}
            </div>
            <div className="bg-white rounded-xl shadow-sm border p-6">
              <h2 className="text-lg font-bold text-gray-800 mb-3 flex items-center gap-2">
                <StickyNote className="w-5 h-5 text-amber-600" /> หมายเหตุ
              </h2>
              <p className="text-sm text-gray-700 whitespace-pre-wrap">{patient.notes || '-'}</p>
            </div>
          </div>
        )}

        {/* โรงพยาบาลและโค้ช */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white rounded-xl shadow-sm border p-6">
            <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
              <Hospital className="w-5 h-5 text-blue-600" /> โรงพยาบาล
            </h2>
            {patient.hospitals ? (
              <div>
                <p className="font-semibold text-gray-800 text-lg">{patient.hospitals.name}</p>
                <div className="flex items-center gap-2 mt-2">
                  {patient.hospitals.type === 'main' ? (
                    <span className="px-2 py-1 bg-blue-100 text-blue-700 rounded text-xs font-semibold">🏢 แม่ข่าย</span>
                  ) : (
                    <span className="px-2 py-1 bg-green-100 text-green-700 rounded text-xs font-semibold">🏥 ลูกข่าย</span>
                  )}
                </div>
              </div>
            ) : <p className="text-gray-500">ไม่ระบุโรงพยาบาล</p>}
          </div>
          <div className="bg-white rounded-xl shadow-sm border p-6">
            <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-purple-600" /> โค้ชผู้ดูแล
            </h2>
            <p className="font-semibold text-gray-800 text-lg">{patient.coach_name || '-'}</p>
            {patient.coach_id && (
              <button onClick={() => router.push(`/admin/staff?user_id=${patient.coach_id}`)}
                className="mt-2 text-sm text-purple-600 hover:underline">ดูโปรไฟล์โค้ช →</button>
            )}
          </div>
        </div>

        {/* Metadata */}
        <div className="bg-gray-50 rounded-xl border p-6">
          <h3 className="text-sm font-semibold text-gray-700 mb-3">ข้อมูลระบบ</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
            <div>
              <p className="text-xs text-gray-500">ID</p>
              <p className="font-mono text-xs text-gray-700 break-all">{patient.id}</p>
            </div>
            <div>
              <p className="text-xs text-gray-500">สถานะ</p>
              <p className={`font-semibold ${patient.is_active ? 'text-green-600' : 'text-red-600'}`}>
                {patient.is_active ? '✅ เปิดใช้งาน' : '❌ ปิดใช้งาน'}
              </p>
            </div>
            <div>
              <p className="text-xs text-gray-500">วันที่สร้าง</p>
              <p className="text-gray-700">{patient.created_at ? formatThaiDate(patient.created_at) : '-'}</p>
            </div>
            <div>
              <p className="text-xs text-gray-500">อัปเดตล่าสุด</p>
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