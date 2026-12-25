// app/admin/appointments/followup/[id]/page.tsx
// ✅ v6 — 26 ธ.ค. 2569: ข้อ 6 (สรุปและคำแนะนำ) สร้างอัตโนมัติเป็นไกด์ไลน์เริ่มต้น
//    - ทุกครั้งที่เปลี่ยนตัวเลือกข้อ 5 (ปริมาณอาหาร/ชนิดอาหาร/ออกกำลังกาย) → regenerate สรุป+คำแนะนำ
//    - ถ้าผู้ใช้พิมพ์แก้เอง → หยุด auto (แสดงปุ่ม "สร้างใหม่จากข้อ 5")
//    - โหมดแก้ไข: ถ้ามีสรุปเดิมแล้วจะไม่ทับ (auto ปิด) · ถ้าว่างจะสร้างให้ทันที
//    - คงลำดับ v5: 1 ผู้รับบริการ · 2 ผู้ดูแล · 3 ข้อมูลติดตาม · 4 รูปภาพ · 5 ปฏิบัติตามแผน · 6 สรุป · 7 ปรับตัว
'use client';
import { useState, useEffect, useRef, useCallback, Suspense } from 'react';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase/client';
import {
  checkSession,
  logout,
  getUserHospitalInfo,
} from '@/lib/supabase/queries';
import {
  ArrowLeft, Calendar, Clock, User, Stethoscope, FileText,
  Camera, Image as ImageIcon, X, Loader2, CheckCircle, AlertCircle,
  Heart, Activity, TrendingUp, Save, LogOut, Hospital, Building2,
  UserCheck, RefreshCw, Sparkles,
} from 'lucide-react';

interface Hospital {
  id: string; name: string; code?: string;
  type?: 'main' | 'sub'; parent_id?: string | null;
}
interface UserHospital {
  id: string; name: string; code?: string;
  type?: 'main' | 'sub'; parent_id?: string | null;
  parent_hospital?: { id: string; name: string; code?: string };
}
interface Coach {
  user_id: string;
  full_name_th: string;
  specialization_th?: string;
  hospital_id?: string;
  hospital_name?: string;
  hospital_type?: 'main' | 'sub';
}
interface Patient {
  id: string;
  first_name: string;
  last_name: string;
  hospital_number: string;
  id_card?: string;
  phone?: string;
  hospital_id?: string;
  coach_id?: string | null;
  hospital_name?: string;
  hospital_code?: string;
  hospital_type?: 'main' | 'sub';
  parent_hospital?: Hospital;
  pam_level?: string;
  zone?: string;
  age?: number;
  bmi?: number;
}

const PATIENT_SELECTS = [
  'id, first_name, last_name, hospital_number, hospital_id, coach_id, pam_level, zone, age, bmi',
  'id, first_name, last_name, hospital_number, hospital_id, pam_level',
  'id, first_name, last_name, hospital_number',
];
const HOSPITAL_SELECTS = ['id, name, code, type, parent_id', 'id, name, type, parent_id', 'id, name'];
const COACH_EMBED_SELECTS = [
  'id, user_id, full_name_th, specialization_th, is_active, users!doctors_user_id_fkey(hospital_id, hospitals(id, name, type))',
  'id, user_id, full_name_th, is_active, users!doctors_user_id_fkey(hospital_id, hospitals(id, name))',
];

function normalizeCoach(d: any): Coach {
  const u = Array.isArray(d.users) ? d.users[0] : d.users;
  const h = Array.isArray(u?.hospitals) ? u.hospitals[0] : u?.hospitals;
  return {
    user_id: d.user_id,
    full_name_th: d.full_name_th || '-',
    specialization_th: d.specialization_th,
    hospital_id: u?.hospital_id,
    hospital_name: h?.name,
    hospital_type: h?.type,
  };
}
async function fetchPatientById(id: string): Promise<Patient | null> {
  for (const sel of PATIENT_SELECTS) {
    const { data, error } = await supabase.from('profiles').select(sel).eq('id', id).maybeSingle();
    if (error) { console.warn(`⚠️ [fetchPatient] "${sel}" → ${error.message}`); continue; }
    if (data) return data as Patient;
    return null;
  }
  return null;
}
async function fetchHospitalById(id: string): Promise<Hospital | null> {
  if (!id) return null;
  for (const sel of HOSPITAL_SELECTS) {
    const { data, error } = await supabase.from('hospitals').select(sel).eq('id', id).maybeSingle();
    if (!error && data) return data as Hospital;
  }
  return null;
}
async function fetchUserExtras(userId: string): Promise<{ id_card?: string; phone?: string }> {
  for (const sel of ['id_card, phone', 'id_card', 'phone']) {
    const { data, error } = await supabase.from('users').select(sel).eq('id', userId).maybeSingle();
    if (!error && data) return data as any;
  }
  return {};
}
async function loadAllHospitals(): Promise<Hospital[]> {
  const { data, error } = await supabase.from('hospitals').select('id, name, code, type, parent_id');
  if (error) { console.error('❌ [loadAllHospitals]', error.message); return []; }
  return (data || []) as Hospital[];
}
function computePatientNetwork(patient: Patient, allHospitals: Hospital[]): { ids: string[]; label: string } {
  if (!patient.hospital_id) return { ids: [], label: '-' };
  const h = allHospitals.find((x) => x.id === patient.hospital_id);
  if (!h) return { ids: [patient.hospital_id], label: patient.hospital_name || '-' };
  const rootId = h.type === 'main' ? h.id : h.parent_id || h.id;
  const net = allHospitals.filter((x) => x.id === rootId || x.parent_id === rootId);
  const main = net.find((x) => x.id === rootId);
  const label = main ? `${main.name}${net.length > 1 ? ` (+${net.length - 1} ลูกข่าย)` : ''}` : h.name || '-';
  return { ids: net.map((x) => x.id), label };
}
async function fetchCoachNetworkList(scopeIds: string[]): Promise<Coach[]> {
  if (!scopeIds.length) return [];
  for (const sel of COACH_EMBED_SELECTS) {
    const { data, error } = await supabase.from('doctors').select(sel).eq('is_active', true).limit(5000);
    if (error || !data || data.length === 0) continue;
    const all = (data as any[]).map(normalizeCoach);
    const inNet = all.filter((c) => c.hospital_id && scopeIds.includes(c.hospital_id));
    if (inNet.length > 0) return inNet.sort((a, b) => (a.full_name_th || '').localeCompare(b.full_name_th || '', 'th'));
  }
  const { data: docs } = await supabase.from('doctors').select('user_id, full_name_th, specialization_th').eq('is_active', true).limit(5000);
  if (!docs || docs.length === 0) return [];
  const userIds = docs.map((d: any) => d.user_id).filter(Boolean);
  const uMap: Record<string, string> = {};
  for (let i = 0; i < userIds.length; i += 900) {
    const { data: us } = await supabase.from('users').select('id, hospital_id').in('id', userIds.slice(i, i + 900));
    (us || []).forEach((u: any) => { if (u.hospital_id) uMap[u.id] = u.hospital_id; });
  }
  const inScope = docs.filter((d: any) => scopeIds.includes(uMap[d.user_id] || ''));
  if (inScope.length === 0) return [];
  const hIds = [...new Set(inScope.map((d: any) => uMap[d.user_id]).filter(Boolean))] as string[];
  const hMap: Record<string, Hospital> = {};
  for (let i = 0; i < hIds.length; i += 900) {
    const { data: hs } = await supabase.from('hospitals').select('id, name, type').in('id', hIds.slice(i, i + 900));
    (hs || []).forEach((h: any) => (hMap[h.id] = h));
  }
  return inScope.map((d: any) => ({
    user_id: d.user_id, full_name_th: d.full_name_th || '-',
    specialization_th: d.specialization_th, hospital_id: uMap[d.user_id],
    hospital_name: hMap[uMap[d.user_id]]?.name, hospital_type: hMap[uMap[d.user_id]]?.type,
  })).sort((a, b) => (a.full_name_th || '').localeCompare(b.full_name_th || '', 'th'));
}
async function fetchCoachByAnyId(id: string): Promise<Coach | null> {
  if (!id) return null;
  for (const col of ['user_id', 'id']) {
    for (const sel of COACH_EMBED_SELECTS) {
      const { data } = await supabase.from('doctors').select(sel).eq(col, id).maybeSingle();
      if (data?.user_id) return normalizeCoach(data);
    }
    const { data } = await supabase.from('doctors').select('user_id, full_name_th, specialization_th').eq(col, id).maybeSingle();
    if (data?.user_id) {
      const { data: u } = await supabase.from('users').select('hospital_id').eq('id', data.user_id).maybeSingle();
      const h = u?.hospital_id ? await fetchHospitalById(u.hospital_id) : null;
      return {
        user_id: data.user_id, full_name_th: data.full_name_th || '-',
        specialization_th: data.specialization_th, hospital_id: u?.hospital_id || undefined,
        hospital_name: h?.name, hospital_type: h?.type,
      };
    }
  }
  return null;
}
const compressImage = (file: File, maxDim = 1400, quality = 0.75): Promise<File> => {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(img, 0, 0, w, h);
      canvas.toBlob((blob) => {
        URL.revokeObjectURL(url);
        if (blob) resolve(new File([blob], file.name.replace(/\.\w+$/, '.jpg'), { type: 'image/jpeg' }));
        else resolve(file);
      }, 'image/jpeg', quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
};

// ============================================================
// ✅ v6: สร้างไกด์ไลน์สรุป+คำแนะนำ จากสถานะการปฏิบัติตามแผน (ข้อ 5)
// ============================================================
const buildGuideline = (fa: string, ft: string, mv: string) => {
  const items = [
    {
      key: 'ปริมาณอาหาร', ok: fa === 'completed',
      tip: 'แนะนำปรับปริมาณอาหารต่อมื้อให้พอดี (ลดข้าว/แป้งลงครึ่งทัพพี หรือใช้จานเล็กลง) และบันทึกปริมาณอาหารทุกวัน',
    },
    {
      key: 'ชนิดอาหาร', ok: ft === 'completed',
      tip: 'แนะนำปรับชนิดอาหาร: ลดหวาน/มัน/เค็ม เลี่ยงเครื่องดื่มหวาน เพิ่มผักและโปรตีนไขมันต่ำในแต่ละมื้อ',
    },
    {
      key: 'การออกกำลังกาย', ok: mv === 'completed',
      tip: 'แนะนำเพิ่มการเคลื่อนไหว: เริ่มเดิน 10-15 นาทีหลังอาหาร หรือออกกำลังกายเบาๆ ตามความพร้อม อย่างน้อย 3-5 วัน/สัปดาห์',
    },
  ];
  const doneCount = items.filter(i => i.ok).length;
  const summary = `ปฏิบัติตามแผน ${doneCount}/3 ด้าน — ` + items.map(i => `${i.key}: ${i.ok ? 'ตามแผน' : 'ไม่ตามแผน'}`).join(', ');
  const recommendations = doneCount === 3
    ? 'ผู้รับบริการปฏิบัติตามแผนได้ดี ควรเสริมแรงบวกและคงพฤติกรรมเดิมต่อเนื่อง นัดติดตามผลตามปกติ'
    : items.filter(i => !i.ok).map(i => `• ${i.tip}`).join('\n');
  return { summary, recommendations };
};

// ============================================================
// 🖥️ FollowupContent
// ============================================================
function FollowupContent() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const pathId = params.id as string;
  const urlAppointmentId = searchParams.get('appointment_id') || '';
  const urlFrom = searchParams.get('from') || '';
  const resolvedPatientIdRef = useRef<string>('');

  const getBackUrl = useCallback(() => {
    const pid = resolvedPatientIdRef.current || pathId;
    if (urlFrom === 'care-pathway-dashboard') return '/admin/care-pathway-dashboard';
    if (urlFrom === 'care-pathway') return `/admin/patients/${pid}/care-pathway?from=care-pathway`;
    if (urlFrom === 'patient-appointments') return `/admin/patients/${pid}/appointments`;
    if (urlFrom === 'followup-history') return `/admin/patients/${pid}/followup-history?from=care-pathway`;
    if (urlFrom === 'appointments-view') return '/admin/appointments/view';
    return '/admin/appointments/view';
  }, [urlFrom, pathId]);

  const [user, setUser] = useState<any>(null);
  const [userHospital, setUserHospital] = useState<UserHospital | null>(null);
  const [allHospitals, setAllHospitals] = useState<Hospital[]>([]);
  const [patient, setPatient] = useState<Patient | null>(null);
  const [coach, setCoach] = useState<Coach | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');
  const [isEditMode, setIsEditMode] = useState(false);
  const [existingFollowup, setExistingFollowup] = useState<any>(null);
  const [followupDate, setFollowupDate] = useState(new Date().toISOString().split('T')[0]);
  const [followupRound, setFollowupRound] = useState(1);
  const [weight, setWeight] = useState('');
  const [waistCircumference, setWaistCircumference] = useState('');
  const [bloodPressureSys, setBloodPressureSys] = useState('');
  const [bloodPressureDia, setBloodPressureDia] = useState('');
  const [bloodSugarDtx, setBloodSugarDtx] = useState('');
  const [confidenceScore, setConfidenceScore] = useState(5);
  const [followupStatus, setFollowupStatus] = useState('excellent');
  const [summary, setSummary] = useState('');
  const [recommendations, setRecommendations] = useState('');
  const [adaptationSummary, setAdaptationSummary] = useState('');
  const [adaptationObstacles, setAdaptationObstacles] = useState('');
  const [adaptationOpportunities, setAdaptationOpportunities] = useState('');
  const [foodAmountStatus, setFoodAmountStatus] = useState('completed');
  const [foodTypeStatus, setFoodTypeStatus] = useState('completed');
  const [movementStatus, setMovementStatus] = useState('completed');
  const [lifeScheduleFiles, setLifeScheduleFiles] = useState<{ file: File; preview: string }[]>([]);
  const [lifeScheduleUrl, setLifeScheduleUrl] = useState('');
  const [floatingChartFiles, setFloatingChartFiles] = useState<{ file: File; preview: string }[]>([]);
  const [floatingChartUrl, setFloatingChartUrl] = useState('');
  const [floatingChartSummary, setFloatingChartSummary] = useState('');
  const [uploading, setUploading] = useState(false);
  const staffDropdownRef = useRef<HTMLDivElement>(null);
  const [networkCoaches, setNetworkCoaches] = useState<Coach[]>([]);
  const [staffSearchTerm, setStaffSearchTerm] = useState('');
  const [isStaffDropdownOpen, setIsStaffDropdownOpen] = useState(false);
  const [scopeLabel, setScopeLabel] = useState('');

  // ✅ v6: auto guideline state
  const [autoGuideline, setAutoGuideline] = useState(true);
  const lastAutoRef = useRef<{ summary: string; recommendations: string } | null>(null);
  const applyGuideline = useCallback((fa: string, ft: string, mv: string) => {
    const g = buildGuideline(fa, ft, mv);
    lastAutoRef.current = g;
    setSummary(g.summary);
    setRecommendations(g.recommendations);
  }, []);

  useEffect(() => {
    const userData = checkSession();
    if (!userData) { router.push('/admin/login'); return; }
    if (!['admin', 'doctor', 'helper', 'osm'].includes(userData.role)) {
      alert('ไม่มีสิทธิ์เข้าถึง'); router.push('/admin/login'); return;
    }
    setUser(userData);
    (async () => {
      try {
        setLoading(true);
        const [uH, allH] = await Promise.all([
          getUserHospitalInfo(userData.id).catch(() => null),
          loadAllHospitals(),
        ]);
        setUserHospital(uH);
        setAllHospitals(allH);
      } catch (e) { console.error('❌ [init]', e); }
      finally { setLoading(false); }
    })();
  }, [router]);

  useEffect(() => {
    const fn = (ev: MouseEvent) => {
      if (staffDropdownRef.current && !staffDropdownRef.current.contains(ev.target as Node))
        setIsStaffDropdownOpen(false);
    };
    document.addEventListener('mousedown', fn);
    return () => document.removeEventListener('mousedown', fn);
  }, []);

  const loadPatientContext = useCallback(async (pid: string, coachIdFromFollowup?: string | null) => {
    const p = await fetchPatientById(pid);
    if (!p) return false;
    const h = await fetchHospitalById(p.hospital_id || '');
    const parent = h?.parent_id ? await fetchHospitalById(h.parent_id) : undefined;
    const extras = await fetchUserExtras(p.id);
    const enriched: Patient = {
      ...p, ...extras,
      hospital_name: h?.name, hospital_code: h?.code, hospital_type: h?.type,
      parent_hospital: parent,
    };
    setPatient(enriched);
    resolvedPatientIdRef.current = pid;
    const { ids, label } = computePatientNetwork(enriched, allHospitals);
    setScopeLabel(label);
    const list = await fetchCoachNetworkList(ids);
    setNetworkCoaches(list);
    const targetCoachId = coachIdFromFollowup || enriched.coach_id || '';
    if (targetCoachId) {
      let found = list.find((c) => c.user_id === targetCoachId) || null;
      if (!found) found = await fetchCoachByAnyId(targetCoachId);
      if (found) {
        setCoach(found);
        setStaffSearchTerm(`${found.full_name_th}${found.specialization_th ? ` (${found.specialization_th})` : ''}`);
      }
    }
    return true;
  }, [allHospitals]);

  const init = useCallback(async () => {
    if (!pathId || !allHospitals.length) return;
    try {
      // ชั้น 1: ลองหาเป็น followup id
      const { data: fu, error: fuErr } = await supabase
        .from('appointment_followups').select('*').eq('id', pathId).maybeSingle();
      if (fuErr) console.warn('[init] followup query:', fuErr.message);
      if (fu) {
        setIsEditMode(true);
        setExistingFollowup(fu);
        setFollowupDate(fu.followup_date || new Date().toISOString().split('T')[0]);
        setFollowupRound(fu.followup_round || 1);
        setWeight(fu.weight?.toString() || '');
        setWaistCircumference(fu.waist_circumference?.toString() || '');
        setBloodPressureSys(fu.blood_pressure_sys?.toString() || '');
        setBloodPressureDia(fu.blood_pressure_dia?.toString() || '');
        setBloodSugarDtx(fu.blood_sugar_dtx?.toString() || '');
        setConfidenceScore(fu.confidence_score ?? 5);
        setFollowupStatus(fu.followup_status || 'excellent');
        setSummary(fu.summary || '');
        setRecommendations(fu.recommendations || '');
        setAdaptationSummary(fu.adaptation_summary || '');
        setAdaptationObstacles(fu.adaptation_obstacles || '');
        setAdaptationOpportunities(fu.adaptation_opportunities || '');
        setFoodAmountStatus(fu.food_amount_status || 'completed');
        setFoodTypeStatus(fu.food_type_status || 'completed');
        setMovementStatus(fu.movement_status || 'completed');
        setLifeScheduleUrl(fu.life_schedule_image_url || '');
        setFloatingChartUrl(fu.floating_chart_image_url || '');
        setFloatingChartSummary(fu.floating_chart_summary || '');
        // ✅ v6: ถ้าเดิมว่าง → สร้างไกด์ไลน์ให้ + เปิด auto / ถ้ามีเนื้อแล้ว → ปิด auto กันทับ
        if (!fu.summary && !fu.recommendations) {
          applyGuideline(fu.food_amount_status || 'completed', fu.food_type_status || 'completed', fu.movement_status || 'completed');
          setAutoGuideline(true);
        } else {
          setAutoGuideline(false);
        }
        await loadPatientContext(fu.user_id, fu.coach_id);
        return;
      }
      // ชั้น 2: ไม่พบ followup → ลองหาเป็น patient id (create mode)
      const ok = await loadPatientContext(pathId);
      if (!ok) {
        setError(`ไม่พบข้อมูล (id: ${pathId}) — ไม่ใช่ followup และไม่ใช่ผู้รับบริการ`);
        return;
      }
      const { count } = await supabase.from('appointment_followups').select('*', { count: 'exact', head: true }).eq('user_id', pathId);
      setFollowupRound((count || 0) + 1);
      // ✅ v6: create mode → สร้างไกด์ไลน์เริ่มต้นจากค่า default (ตามแผนทั้งหมด)
      applyGuideline('completed', 'completed', 'completed');
      setAutoGuideline(true);
    } catch (e: any) {
      console.error('❌ [init]', e);
      setError(e?.message || 'เกิดข้อผิดพลาดในการโหลดข้อมูล');
    }
  }, [pathId, allHospitals, loadPatientContext, applyGuideline]);

  useEffect(() => {
    if (loading || !pathId) return;
    void init();
  }, [loading, pathId, init]);

  // ✅ v6: เปลี่ยนข้อ 5 → regenerate ข้อ 6 (ถ้า auto ยังเปิด)
  const handleCompliance = (field: 'foodAmountStatus' | 'foodTypeStatus' | 'movementStatus', value: string) => {
    if (field === 'foodAmountStatus') setFoodAmountStatus(value);
    else if (field === 'foodTypeStatus') setFoodTypeStatus(value);
    else setMovementStatus(value);
    if (autoGuideline) {
      const fa = field === 'foodAmountStatus' ? value : foodAmountStatus;
      const ft = field === 'foodTypeStatus' ? value : foodTypeStatus;
      const mv = field === 'movementStatus' ? value : movementStatus;
      applyGuideline(fa, ft, mv);
    }
  };

  const addImages = (files: FileList | null, setter: React.Dispatch<React.SetStateAction<{ file: File; preview: string }[]>>) => {
    if (!files) return;
    const valid = Array.from(files).filter(f => f.type.startsWith('image/'));
    if (valid.length > 1) { alert('แนบรูปได้ 1 ใบเท่านั้น'); return; }
    setter(prev => [...prev, ...valid.map(f => ({ file: f, preview: URL.createObjectURL(f) }))]);
  };

  const uploadImage = async (files: { file: File; preview: string }[], bucket: string, pathPrefix: string): Promise<string> => {
    if (files.length === 0) return '';
    setUploading(true);
    try {
      const file = files[0].file;
      const compressed = await compressImage(file);
      const path = `${pathPrefix}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
      const { error } = await supabase.storage.from(bucket).upload(path, compressed, { contentType: 'image/jpeg' });
      if (error) throw error;
      const { data } = supabase.storage.from(bucket).getPublicUrl(path);
      return data?.publicUrl || '';
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patient || !coach) { setError('กรุณาเลือกผู้รับบริการและผู้ดูแล'); return; }
    setSubmitting(true); setError('');
    try {
      let lifeUrl = lifeScheduleUrl;
      let floatingUrl = floatingChartUrl;
      if (lifeScheduleFiles.length > 0) lifeUrl = await uploadImage(lifeScheduleFiles, 'life-schedule-images', `${patient.id}/life`);
      if (floatingChartFiles.length > 0) floatingUrl = await uploadImage(floatingChartFiles, 'floating-chart-images', `${patient.id}/floating`);

      const record: any = {
        user_id: patient.id,
        coach_id: coach.user_id,
        appointment_id: urlAppointmentId || existingFollowup?.appointment_id || null,
        followup_date: followupDate,
        followup_round: followupRound,
        weight: weight ? parseFloat(weight) : null,
        waist_circumference: waistCircumference ? parseFloat(waistCircumference) : null,
        blood_pressure_sys: bloodPressureSys ? parseInt(bloodPressureSys) : null,
        blood_pressure_dia: bloodPressureDia ? parseInt(bloodPressureDia) : null,
        blood_sugar_dtx: bloodSugarDtx ? parseFloat(bloodSugarDtx) : null,
        confidence_score: confidenceScore,
        followup_status: followupStatus,
        summary: summary || null,
        recommendations: recommendations || null,
        adaptation_summary: adaptationSummary || null,
        adaptation_obstacles: adaptationObstacles || null,
        adaptation_opportunities: adaptationOpportunities || null,
        food_amount_status: foodAmountStatus,
        food_type_status: foodTypeStatus,
        movement_status: movementStatus,
        life_schedule_image_url: lifeUrl || null,
        floating_chart_image_url: floatingUrl || null,
        floating_chart_summary: floatingChartSummary || null,
        created_by: user?.id,
        updated_at: new Date().toISOString(),
      };
      let result;
      if (isEditMode && pathId) {
        result = await supabase.from('appointment_followups').update(record).eq('id', pathId);
      } else {
        result = await supabase.from('appointment_followups').insert(record);
      }
      if (result.error) throw result.error;
      setSuccess(true);
      setTimeout(() => router.push(getBackUrl()), 1500);
    } catch (e: any) {
      console.error('❌ [submit]', e);
      setError(e?.message || 'เกิดข้อผิดพลาดในการบันทึก');
    } finally {
      setSubmitting(false);
    }
  };

  if (success) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center bg-white p-8 rounded-xl shadow-lg border border-green-100">
          <CheckCircle className="w-16 h-16 text-green-500 mx-auto mb-4" />
          <h2 className="text-2xl font-bold text-gray-800 mb-2">บันทึกการติดตามผลสำเร็จ!</h2>
          <p className="text-gray-600">กำลังกลับไปยังหน้าก่อนหน้านี้...</p>
        </div>
      </div>
    );
  }
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <Loader2 className="w-12 h-12 animate-spin text-blue-500 mx-auto mb-4" />
          <p className="text-gray-600">กำลังโหลด...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 pb-12">
      <div className="bg-white shadow-sm border-b border-gray-200">
        <div className="max-w-5xl mx-auto px-4 py-6">
          <button onClick={() => router.push(getBackUrl())} className="flex items-center gap-2 text-gray-600 hover:text-gray-800 mb-4">
            <ArrowLeft className="w-4 h-4" /> กลับ
          </button>
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div>
              <h1 className="text-3xl font-bold text-gray-800 flex items-center gap-3">
                <span className="bg-blue-100 text-blue-600 p-2 rounded-lg"><Calendar className="w-6 h-6" /></span>
                {isEditMode ? 'แก้ไขการติดตามผล' : 'บันทึกการติดตามผล'}
              </h1>
              <p className="text-gray-600 mt-1">บันทึกผลการติดตามผู้รับบริการ</p>
            </div>
            <div className="flex items-center gap-4 flex-wrap">
              {userHospital && (
                <div className="text-right bg-blue-50 px-4 py-3 rounded-xl border border-blue-200">
                  <p className="font-semibold text-gray-800">{user?.full_name_th}</p>
                  <p className="text-xs text-gray-500">{userHospital.name} ({userHospital.type === 'main' ? 'แม่ข่าย' : 'ลูกข่าย'})</p>
                </div>
              )}
              <button onClick={() => { logout(); router.push('/admin/login'); }} className="px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600">
                <LogOut className="w-4 h-4 inline mr-2" /> ออกจากระบบ
              </button>
            </div>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="max-w-5xl mx-auto px-4 py-6 space-y-6">
        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-600 mt-0.5" />
            <p className="text-red-700">{error}</p>
            <button type="button" onClick={() => setError('')} className="ml-auto text-red-600"><X className="w-5 h-5" /></button>
          </div>
        )}

        {/* SECTION 1: ผู้รับบริการ */}
        <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-200">
          <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
            <span className="w-8 h-8 bg-blue-100 rounded-full flex items-center justify-center text-blue-600 text-sm font-bold">1</span>
            ผู้รับบริการ
          </h2>
          {patient ? (
            <div className="border-2 border-green-300 bg-green-50/60 rounded-xl p-5">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 bg-green-100 rounded-full flex items-center justify-center shrink-0">
                  <User className="w-6 h-6 text-green-600" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-green-600 mb-1 flex items-center gap-1">
                    <CheckCircle className="w-3.5 h-3.5" /> ผู้รับบริการ
                  </p>
                  <p className="text-lg font-bold text-gray-800">{patient.first_name} {patient.last_name}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-600">
                    <span className="flex items-center gap-1 bg-white px-2 py-1 rounded border border-green-200 font-mono">HN: {patient.hospital_number}</span>
                    {patient.pam_level && (
                      <span className="px-2 py-1 bg-indigo-100 text-indigo-700 rounded-full font-semibold">
                        ระดับความพร้อม: {patient.pam_level}
                      </span>
                    )}
                    {patient.hospital_name && (
                      <span className="flex items-center gap-1 bg-white px-2 py-1 rounded border border-green-200">
                        <Hospital className="w-3 h-3 text-gray-400" />
                        รพ.: {patient.hospital_name}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="text-center py-6 text-gray-500"><p>ไม่พบข้อมูลผู้รับบริการ</p></div>
          )}
        </div>

        {/* SECTION 2: ผู้ดูแล */}
        <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-200">
          <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
            <span className="w-8 h-8 bg-purple-100 rounded-full flex items-center justify-center text-purple-600 text-sm font-bold">2</span>
            ผู้ดูแล / แพทย์
          </h2>
          {coach ? (
            <div className="border-2 border-purple-300 bg-purple-50/60 rounded-xl p-5">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 bg-purple-100 rounded-full flex items-center justify-center shrink-0">
                  <Stethoscope className="w-6 h-6 text-purple-600" />
                </div>
                <div>
                  <p className="text-xs font-semibold text-purple-600 mb-1">ผู้ดูแล</p>
                  <p className="text-lg font-bold text-gray-800">{coach.full_name_th}</p>
                  {coach.hospital_name && <p className="text-xs text-gray-600 mt-1">สังกัด: {coach.hospital_name}</p>}
                </div>
              </div>
            </div>
          ) : (
            <div ref={staffDropdownRef} className="relative">
              <input type="text" placeholder="ค้นหาผู้ดูแล..."
                value={staffSearchTerm}
                onChange={(e) => { setStaffSearchTerm(e.target.value); setIsStaffDropdownOpen(true); }}
                onFocus={() => setIsStaffDropdownOpen(true)}
                className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-500" />
              {isStaffDropdownOpen && networkCoaches.length > 0 && (
                <div className="absolute z-20 w-full mt-1 bg-white border border-gray-200 rounded-lg shadow-xl max-h-60 overflow-y-auto">
                  {networkCoaches.filter(c => (c.full_name_th || '').toLowerCase().includes(staffSearchTerm.toLowerCase())).map((c) => (
                    <div key={c.user_id} onClick={() => { setCoach(c); setStaffSearchTerm(c.full_name_th); setIsStaffDropdownOpen(false); }}
                      className="px-4 py-3 hover:bg-purple-50 cursor-pointer border-b border-gray-100">
                      <div className="font-medium text-gray-800">{c.full_name_th}</div>
                      <div className="text-xs text-gray-500">{c.hospital_name || '-'}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* SECTION 3: ข้อมูลการติดตาม */}
        <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-200">
          <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
            <span className="w-8 h-8 bg-orange-100 rounded-full flex items-center justify-center text-orange-600 text-sm font-bold">3</span>
            ข้อมูลการติดตาม
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">วันที่ติดตาม</label>
              <input type="date" value={followupDate} onChange={(e) => setFollowupDate(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">รอบที่</label>
              <input type="number" value={followupRound} onChange={(e) => setFollowupRound(parseInt(e.target.value) || 1)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500" />
            </div>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">น้ำหนัก (กก.)</label>
              <input type="number" step="0.1" value={weight} onChange={(e) => setWeight(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">รอบเอว (ซม.)</label>
              <input type="number" step="0.1" value={waistCircumference} onChange={(e) => setWaistCircumference(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">ความดัน SYS</label>
              <input type="number" value={bloodPressureSys} onChange={(e) => setBloodPressureSys(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">ความดัน DIA</label>
              <input type="number" value={bloodPressureDia} onChange={(e) => setBloodPressureDia(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">น้ำตาล (mg/dL)</label>
              <input type="number" step="0.1" value={bloodSugarDtx} onChange={(e) => setBloodSugarDtx(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">ความมั่นใจ (0-10)</label>
              <input type="number" min="0" max="10" value={confidenceScore} onChange={(e) => setConfidenceScore(parseInt(e.target.value) || 0)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">สถานะ</label>
              <select value={followupStatus} onChange={(e) => setFollowupStatus(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-orange-500">
                <option value="excellent">ดีเยี่ยม</option>
                <option value="good">ดี</option>
                <option value="fair">พอใช้</option>
                <option value="needs_improvement">ต้องปรับปรุง</option>
                <option value="monitoring">เฝ้าระวัง</option>
              </select>
            </div>
          </div>
        </div>

        {/* SECTION 4: รูปภาพประกอบ */}
        <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-200">
          <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
            <span className="w-8 h-8 bg-cyan-100 rounded-full flex items-center justify-center text-cyan-600 text-sm font-bold">4</span>
            รูปภาพประกอบ
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2 flex items-center gap-2">
                <ImageIcon className="w-4 h-4" /> ตารางชีวิตประจำวัน
              </label>
              {lifeScheduleUrl ? (
                <div className="relative">
                  <img src={lifeScheduleUrl} alt="Life Schedule" className="w-full h-48 object-cover rounded-lg border" />
                  <button type="button" onClick={() => setLifeScheduleUrl('')} className="absolute top-2 right-2 p-1 bg-red-500 text-white rounded-full">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <label className="block border-2 border-dashed border-gray-300 rounded-lg p-6 text-center cursor-pointer hover:bg-gray-50">
                  <Camera className="w-8 h-8 mx-auto mb-2 text-gray-400" />
                  <p className="text-sm text-gray-600">แตะเพื่อเลือกรูป</p>
                  <input type="file" accept="image/*" onChange={(e) => addImages(e.target.files, setLifeScheduleFiles)} className="hidden" />
                </label>
              )}
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2 flex items-center gap-2">
                <TrendingUp className="w-4 h-4" /> กราฟแนวโน้ม
              </label>
              {floatingChartUrl ? (
                <div className="relative">
                  <img src={floatingChartUrl} alt="Floating Chart" className="w-full h-48 object-cover rounded-lg border" />
                  <button type="button" onClick={() => setFloatingChartUrl('')} className="absolute top-2 right-2 p-1 bg-red-500 text-white rounded-full">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <label className="block border-2 border-dashed border-gray-300 rounded-lg p-6 text-center cursor-pointer hover:bg-gray-50">
                  <Camera className="w-8 h-8 mx-auto mb-2 text-gray-400" />
                  <p className="text-sm text-gray-600">แตะเพื่อเลือกรูป</p>
                  <input type="file" accept="image/*" onChange={(e) => addImages(e.target.files, setFloatingChartFiles)} className="hidden" />
                </label>
              )}
              <input type="text" value={floatingChartSummary} onChange={(e) => setFloatingChartSummary(e.target.value)}
                placeholder="คำอธิบายกราฟ (ถ้ามี)" className="w-full mt-2 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-cyan-500" />
            </div>
          </div>
        </div>

        {/* SECTION 5: การปฏิบัติตามแผน */}
        <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-200">
          <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
            <span className="w-8 h-8 bg-pink-100 rounded-full flex items-center justify-center text-pink-600 text-sm font-bold">5</span>
            การปฏิบัติตามแผน
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">ปริมาณอาหาร</label>
              <select value={foodAmountStatus} onChange={(e) => handleCompliance('foodAmountStatus', e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-pink-500">
                <option value="completed">✅ ตามแผน</option>
                <option value="not_completed">❌ ไม่ตามแผน</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">ชนิดอาหาร</label>
              <select value={foodTypeStatus} onChange={(e) => handleCompliance('foodTypeStatus', e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-pink-500">
                <option value="completed">✅ ตามแผน</option>
                <option value="not_completed">❌ ไม่ตามแผน</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">การออกกำลังกาย</label>
              <select value={movementStatus} onChange={(e) => handleCompliance('movementStatus', e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-pink-500">
                <option value="completed">✅ ตามแผน</option>
                <option value="not_completed">❌ ไม่ตามแผน</option>
              </select>
            </div>
          </div>
          <p className="text-xs text-gray-500 mt-3">💡 การเปลี่ยนตัวเลือกด้านบนจะอัปเดต "สรุปและคำแนะนำ" (ข้อ 6) ให้อัตโนมัติเป็นไกด์ไลน์เริ่มต้น</p>
        </div>

        {/* SECTION 6: สรุปและคำแนะนำ */}
        <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-200">
          <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
            <h2 className="text-lg font-bold text-gray-800 flex items-center gap-2">
              <span className="w-8 h-8 bg-green-100 rounded-full flex items-center justify-center text-green-600 text-sm font-bold">6</span>
              สรุปและคำแนะนำ
            </h2>
            {autoGuideline ? (
              <span className="text-xs text-green-700 bg-green-50 border border-green-200 rounded-full px-3 py-1 flex items-center gap-1">
                <Sparkles className="w-3 h-3" /> สร้างอัตโนมัติจากข้อ 5 (แก้ไขได้ — หากแก้ไขระบบจะหยุดอัตโนมัติ)
              </span>
            ) : (
              <button type="button"
                onClick={() => { applyGuideline(foodAmountStatus, foodTypeStatus, movementStatus); setAutoGuideline(true); }}
                className="text-xs text-blue-700 bg-blue-50 border border-blue-200 rounded-full px-3 py-1 hover:bg-blue-100 flex items-center gap-1">
                <RefreshCw className="w-3 h-3" /> สร้างสรุปอัตโนมัติจากข้อ 5 อีกครั้ง
              </button>
            )}
          </div>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">สรุปผลการติดตาม</label>
              <textarea value={summary}
                onChange={(e) => {
                  setSummary(e.target.value);
                  if (lastAutoRef.current && e.target.value !== lastAutoRef.current.summary) setAutoGuideline(false);
                }}
                rows={3}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 resize-none" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">คำแนะนำ</label>
              <textarea value={recommendations}
                onChange={(e) => {
                  setRecommendations(e.target.value);
                  if (lastAutoRef.current && e.target.value !== lastAutoRef.current.recommendations) setAutoGuideline(false);
                }}
                rows={3}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 resize-none" />
            </div>
          </div>
        </div>

        {/* SECTION 7: การปรับตัว */}
        <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-200">
          <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
            <span className="w-8 h-8 bg-indigo-100 rounded-full flex items-center justify-center text-indigo-600 text-sm font-bold">7</span>
            การปรับตัว
          </h2>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">สรุปการปรับตัว</label>
              <textarea value={adaptationSummary} onChange={(e) => setAdaptationSummary(e.target.value)} rows={2}
                className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 resize-none" />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">อุปสรรค</label>
                <textarea value={adaptationObstacles} onChange={(e) => setAdaptationObstacles(e.target.value)} rows={2}
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 resize-none" />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">โอกาส/จุดแข็ง</label>
                <textarea value={adaptationOpportunities} onChange={(e) => setAdaptationOpportunities(e.target.value)} rows={2}
                  className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 resize-none" />
              </div>
            </div>
          </div>
        </div>

        {/* Submit */}
        <div className="flex gap-4 pt-4 pb-8">
          <button type="submit" disabled={submitting || !patient || !coach}
            className="flex-1 bg-gradient-to-r from-blue-600 to-cyan-600 text-white font-bold py-4 rounded-xl hover:from-blue-700 hover:to-cyan-700 transition-all disabled:opacity-50 flex items-center justify-center gap-2 shadow-lg">
            {submitting || uploading ? <><Loader2 className="w-5 h-5 animate-spin" /> กำลังบันทึก...</> : <><Save className="w-5 h-5" /> {isEditMode ? 'อัปเดตการติดตามผล' : 'บันทึกการติดตามผล'}</>}
          </button>
          <button type="button" onClick={() => router.push(getBackUrl())} className="px-8 py-4 bg-gray-500 text-white font-bold rounded-xl hover:bg-gray-600 transition-all">
            ยกเลิก
          </button>
        </div>
      </form>
    </div>
  );
}

export default function FollowupPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <Loader2 className="w-12 h-12 animate-spin text-blue-500" />
      </div>
    }>
      <FollowupContent />
    </Suspense>
  );
}