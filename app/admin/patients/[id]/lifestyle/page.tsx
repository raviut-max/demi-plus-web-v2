// app/admin/patients/[id]/lifestyle/page.tsx
// ✅ Phase 1 — "รู้จักชีวิตของผู้รับบริการ" (ตารางชีวิตของฉัน)
//    4 ส่วนตามเอกสาร: 1)ภาพใบงาน 2)สรุปวิถีชีวิต 3)โอกาส(structured) 4)ข้อจำกัด
//    3 mode ในหน้าเดียว: create(อสม.) → review(จนท.) → agree(ยืนยันข้อตกลง)
'use client';
import { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase/client';
import { checkSession, isSuperAdmin, getAccessibleHospitalIds } from '@/lib/supabase/queries';
import {
  ArrowLeft, Loader2, AlertCircle, Image as ImageIcon, Plus, Trash2,
  Send, CheckCircle2, XCircle, Clock, FileText, Users, ShieldCheck,
  Pencil, ClipboardCheck, Handshake,
} from 'lucide-react';

// ============================================================
// 🧰 Constants (ตามเอกสาร)
// ============================================================
const TIME_PERIODS = [
  { value: 'morning', label: 'เช้า' },
  { value: 'noon', label: 'กลางวัน' },
  { value: 'afternoon', label: 'บ่าย' },
  { value: 'evening', label: 'เย็น' },
  { value: 'night', label: 'ก่อนนอน' },
  { value: 'other', label: 'อื่นๆ' },
];
const BEHAVIOR_CATS = [
  { value: 'reduce_carb', label: 'ลดแป้ง' },
  { value: 'reduce_sugar', label: 'ลดน้ำตาลและของหวาน' },
  { value: 'increase_protein', label: 'เพิ่มโปรตีน' },
  { value: 'exercise', label: 'เพิ่มเคลื่อนไหว/ออกกำลังกาย' },
  { value: 'sleep', label: 'ปรับการนอน' },
  { value: 'quit_smoke', label: 'ลดหรือเลิกบุหรี่' },
];
const INTERESTS = [
  { value: 'want_to_try', label: 'อยากลอง', cls: 'bg-green-100 text-green-700' },
  { value: 'thinking', label: 'ขอคิดดูก่อน', cls: 'bg-yellow-100 text-yellow-700' },
  { value: 'not_ready', label: 'ยังไม่พร้อม', cls: 'bg-gray-100 text-gray-600' },
];
const REVIEW_UI: Record<string, { label: string; cls: string }> = {
  pending: { label: 'รอทบทวน', cls: 'bg-gray-100 text-gray-500' },
  keep:    { label: 'รับไว้', cls: 'bg-green-100 text-green-700' },
  edit:    { label: 'ปรับแล้ว', cls: 'bg-blue-100 text-blue-700' },
  reject:  { label: 'ไม่รับ', cls: 'bg-red-100 text-red-600' },
};
const AGREE_UI: Record<string, { label: string; cls: string }> = {
  pending: { label: 'รอข้อตกลง', cls: 'bg-gray-100 text-gray-500' },
  yes:     { label: '✅ ตกลง', cls: 'bg-green-100 text-green-700' },
  no:      { label: '❌ ไม่ตกลง', cls: 'bg-red-100 text-red-600' },
};
const STATUS_UI: Record<string, { label: string; cls: string; icon: any }> = {
  submitted: { label: 'อสม. ส่งแล้ว — รอเจ้าหน้าที่ทบทวน', cls: 'bg-amber-100 text-amber-700', icon: Clock },
  reviewed:  { label: 'จนท. เสนอแล้ว — รอผู้รับบริการยืนยัน', cls: 'bg-blue-100 text-blue-700', icon: ClipboardCheck },
  agreed:    { label: 'เสร็จสิ้น — มีข้อตกลงร่วมกัน', cls: 'bg-green-100 text-green-700', icon: Handshake },
};
const tpLabel = (v: string) => TIME_PERIODS.find(t => t.value === v)?.label || v;
const bcLabel = (v: string) => BEHAVIOR_CATS.find(b => b.value === v)?.label || v;

const formatThaiDate = (d: string | null | undefined) => {
  if (!d) return '-';
  const date = new Date(d);
  if (isNaN(date.getTime())) return '-';
  const m = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
  return `${date.getDate()} ${m[date.getMonth()]} ${date.getFullYear() + 543}`;
};

interface Opportunity {
  id: string; session_id: string;
  time_period: string; current_routine: string; want_to_try: string;
  behavior_category: string; interest_level: string;
  review_status: string; target_freq_per_week: number | null;
  target_unit: string | null; target_note: string | null;
  agreed: string; agreed_note: string | null;
}
interface Session {
  id: string; user_id: string; created_by: string;
  worksheet_image_url: string | null; lifestyle_summary: string | null;
  limitations: string | null; status: string;
  reviewed_by: string | null; reviewed_at: string | null;
  agreed_by: string | null; agreed_role: string | null; agreed_at: string | null;
  created_at: string;
}
interface DraftOpp {
  time_period: string; current_routine: string; want_to_try: string;
  behavior_category: string; interest_level: string;
}
const emptyDraft = (): DraftOpp => ({
  time_period: 'morning', current_routine: '', want_to_try: '',
  behavior_category: 'exercise', interest_level: 'want_to_try',
});

// ============================================================
// 🖥️ LifestyleContent
// ============================================================
function LifestyleContent() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const patientId = params.id as string;
  const fromParam = searchParams.get('from');

  const [user, setUser] = useState<any>(null);
  const [patient, setPatient] = useState<any>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorDetail, setErrorDetail] = useState('');

  // form state
  const [summary, setSummary] = useState('');
  const [limitations, setLimitations] = useState('');
  const [drafts, setDrafts] = useState<DraftOpp[]>([emptyDraft()]);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);

  // review/agree state: {oppId: {review_status, target_freq_per_week, target_unit, target_note, agreed, agreed_note}}
  const [edits, setEdits] = useState<Record<string, any>>({});

  useEffect(() => {
    const userData = checkSession();
    if (!userData) { router.push('/admin/login'); return; }
    if (!['admin', 'doctor', 'helper', 'osm'].includes(userData.role)) {
      alert('ไม่มีสิทธิ์เข้าถึง'); router.push('/admin/login'); return;
    }
    setUser(userData);
  }, [router]);

  const load = useCallback(async () => {
    if (!user || !patientId) return;
    setLoading(true);
    try {
      const { data: prof } = await supabase.from('profiles').select('*').eq('id', patientId).maybeSingle();
      if (!prof) { setErrorDetail('ไม่พบผู้รับบริการ'); setLoading(false); return; }
      if (!isSuperAdmin(user)) {
        const ids = await getAccessibleHospitalIds(user.id);
        if (prof.hospital_id && !ids.includes(prof.hospital_id)) {
          setErrorDetail('ไม่มีสิทธิ์เข้าถึงผู้รับบริการในโรงพยาบาลนี้'); setLoading(false); return;
        }
      }
      setPatient(prof);

      const res = await fetch(`/api/admin/lifestyle?patientId=${patientId}&userId=${user.id}`);
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'โหลดไม่สำเร็จ');
      setSessions(data.sessions || []);
      setOpportunities(data.opportunities || []);
      setErrorDetail('');
    } catch (e: any) {
      console.error('❌ [Lifestyle]', e);
      setErrorDetail(e?.message || String(e));
    } finally { setLoading(false); }
  }, [user, patientId]);

  useEffect(() => { load(); }, [load]);

  // ---------- derived ----------
  const latest = sessions[0] || null;
  const latestOpps = latest ? opportunities.filter(o => o.session_id === latest.id) : [];
  const isStaffReviewer = user && ['admin', 'doctor'].includes(user.role);
  const mode = !latest ? 'create'
    : latest.status === 'submitted' ? (isStaffReviewer ? 'review' : 'view')
    : latest.status === 'reviewed' ? 'agree'
    : 'view';

  const handleBack = () => {
    if (fromParam === 'care-pathway') router.push(`/admin/patients/${patientId}/care-pathway`);
    else router.push(`/admin/patients/${patientId}`);
  };

  const fileToBase64 = (f: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.onerror = reject;
      r.readAsDataURL(f);
    });

  // ---------- create (อสม./จนท. บันทึก) ----------
  const handleCreate = async () => {
    const valid = drafts.filter(d => d.current_routine.trim() && d.want_to_try.trim());
    if (valid.length === 0) { alert('กรุณาเพิ่มอย่างน้อย 1 โอกาส (มีทั้ง "เดิม" และ "อยากลอง")'); return; }
    setSaving(true);
    try {
      const imageBase64 = imageFile ? await fileToBase64(imageFile) : null;
      const res = await fetch('/api/admin/lifestyle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create', userId: user.id, patientId,
          lifestyleSummary: summary.trim() || null,
          limitations: limitations.trim() || null,
          opportunities: valid, imageBase64,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'บันทึกไม่สำเร็จ');
      setSummary(''); setLimitations(''); setDrafts([emptyDraft()]);
      setImageFile(null); setImagePreview(null);
      await load();
      alert(`✅ บันทึกและส่งให้เจ้าหน้าที่แล้ว (${data.opportunities} โอกาส)`);
    } catch (e: any) {
      alert('❌ ' + (e?.message || 'บันทึกไม่สำเร็จ'));
    } finally { setSaving(false); }
  };

  // ---------- review (จนท. ทบทวน/ปรับ) ----------
  const handleReview = async () => {
    const items = latestOpps.map(o => ({
      id: o.id,
      review_status: edits[o.id]?.review_status || o.review_status || 'keep',
      target_freq_per_week: edits[o.id]?.target_freq_per_week ?? o.target_freq_per_week,
      target_unit: edits[o.id]?.target_unit ?? o.target_unit,
      target_note: edits[o.id]?.target_note ?? o.target_note,
    }));
    setSaving(true);
    try {
      const res = await fetch('/api/admin/lifestyle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'review', userId: user.id, sessionId: latest!.id, items }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'ทบทวนไม่สำเร็จ');
      setEdits({});
      await load();
      alert('✅ ทบทวนแล้ว — ส่งให้ผู้รับบริการยืนยันข้อตกลง');
    } catch (e: any) {
      alert('❌ ' + (e?.message || 'ทบทวนไม่สำเร็จ'));
    } finally { setSaving(false); }
  };

  // ---------- agree (ยืนยันข้อตกลง — จนท./อสม. กดแทนได้) ----------
  const handleAgree = async () => {
    const items = latestOpps
      .filter(o => (o.review_status === 'keep' || o.review_status === 'edit'))
      .map(o => ({
        id: o.id,
        agreed: edits[o.id]?.agreed || 'yes',
        agreed_note: edits[o.id]?.agreed_note ?? o.agreed_note,
      }));
    if (items.length === 0) { alert('ไม่มีรายการที่จนท. รับไว้/ปรับ — กลับไปทบทวนก่อน'); return; }
    setSaving(true);
    try {
      const res = await fetch('/api/admin/lifestyle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'agree', userId: user.id, sessionId: latest!.id, items }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'ยืนยันไม่สำเร็จ');
      setEdits({});
      await load();
      alert('✅ บันทึกข้อตกลงร่วมกันแล้ว');
    } catch (e: any) {
      alert('❌ ' + (e?.message || 'ยืนยันไม่สำเร็จ'));
    } finally { setSaving(false); }
  };

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center bg-gray-50"><Loader2 className="w-12 h-12 animate-spin text-blue-500" /></div>;
  }
  if (errorDetail || !patient) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center max-w-md p-6 bg-white rounded-xl shadow">
          <AlertCircle className="w-12 h-12 mx-auto mb-4 text-red-400" />
          <p className="text-sm text-red-600 mb-4">{errorDetail || 'ไม่พบข้อมูล'}</p>
          <button onClick={handleBack} className="px-4 py-2 bg-blue-500 text-white rounded-lg">กลับ</button>
        </div>
      </div>
    );
  }

  const StatusChip = () => {
    if (!latest) return null;
    const s = STATUS_UI[latest.status] || STATUS_UI.submitted;
    const Icon = s.icon;
    return (
      <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${s.cls}`}>
        <Icon className="w-3.5 h-3.5" /> {s.label}
      </span>
    );
  };

  return (
    <div className="min-h-screen bg-gray-50 pb-16">
      {/* Header */}
      <div className="bg-white shadow-sm border-b sticky top-0 z-30">
        <div className="max-w-4xl mx-auto px-4 py-4">
          <button onClick={handleBack} className="flex items-center gap-2 text-gray-600 hover:text-gray-800 mb-2">
            <ArrowLeft className="w-4 h-4" />
            {fromParam === 'care-pathway' ? 'กลับ Care Pathway' : 'กลับหน้าผู้รับบริการ'}
          </button>
          <div className="flex items-center gap-3 flex-wrap">
            <div className="w-10 h-10 bg-gradient-to-br from-teal-400 to-emerald-500 rounded-full flex items-center justify-center">
              <Users className="w-5 h-5 text-white" />
            </div>
            <div className="flex-1 min-w-0">
              <h1 className="text-xl font-bold text-gray-800">รู้จักชีวิตของผู้รับบริการ</h1>
              <p className="text-xs text-gray-500">
                {patient.first_name} {patient.last_name} | HN: {patient.hospital_number || '-'} | {patient.pam_level || 'L2'}
                {' '}· บันทึกโดย {user?.role === 'osm' || user?.role === 'helper' ? 'อสม.' : 'เจ้าหน้าที่'}
              </p>
            </div>
            <StatusChip />
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 py-6 space-y-6">

        {/* ===== MODE: create (ไม่มี session หรือ view + ปุ่มเพิ่มรอบใหม่) ===== */}
        {(mode === 'create') && (
          <>
            {/* ส่วนที่ 1: ภาพใบงาน */}
            <div className="bg-white rounded-xl shadow-sm border p-5">
              <h3 className="font-bold text-gray-800 mb-1 flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-teal-600" /> 1. ตารางชีวิตของฉัน (ภาพใบงาน)
              </h3>
              <p className="text-xs text-gray-500 mb-3">ใช้โทรศัพท์ถ่ายภาพใบงาน หรือเว้นไว้ถ้าบันทึกโดยตรง</p>
              <label className="flex flex-col items-center justify-center gap-2 w-full h-32 border-2 border-dashed border-gray-300 rounded-xl cursor-pointer hover:border-teal-400 hover:bg-teal-50/50 transition-all">
                {imagePreview ? (
                  <img src={imagePreview} alt="preview" className="h-full object-contain rounded-lg" />
                ) : (
                  <>
                    <ImageIcon className="w-8 h-8 text-gray-400" />
                    <span className="text-sm text-gray-500">แตะเพื่อเลือกภาพใบงาน</span>
                  </>
                )}
                <input type="file" accept="image/*" className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setImageFile(f);
                    setImagePreview(f ? URL.createObjectURL(f) : null);
                  }} />
              </label>
            </div>

            {/* ส่วนที่ 2: สรุปวิถีชีวิต */}
            <div className="bg-white rounded-xl shadow-sm border p-5">
              <h3 className="font-bold text-gray-800 mb-1 flex items-center gap-2">
                <FileText className="w-4 h-4 text-teal-600" /> 2. สิ่งที่ได้รู้เกี่ยวกับวิถีชีวิต
              </h3>
              <textarea value={summary} onChange={(e) => setSummary(e.target.value)} rows={3}
                placeholder='เช่น "ตื่นตีห้า กวาดบ้าน เช้าขี่รถขายของ กินอาหารตามสั่งเที่ยง บ่ายพักผ่อน เย็นไปรับหลาน"'
                className="w-full p-3 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-teal-500" />
            </div>

            {/* ส่วนที่ 3: โอกาส (structured) */}
            <div className="bg-white rounded-xl shadow-sm border p-5">
              <h3 className="font-bold text-gray-800 mb-1 flex items-center gap-2">
                <Plus className="w-4 h-4 text-teal-600" /> 3. โอกาสในการปรับพฤติกรรมที่คุยกัน
              </h3>
              <p className="text-xs text-gray-500 mb-3">เพิ่มได้หลายรายการ — ไม่ต้องกรอกทั้ง 9 ช่วงเวลา</p>
              <div className="space-y-3">
                {drafts.map((d, i) => (
                  <div key={i} className="border border-gray-200 rounded-lg p-3 space-y-2 bg-gray-50/50">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-gray-500">รายการที่ {i + 1}</span>
                      {drafts.length > 1 && (
                        <button onClick={() => setDrafts(prev => prev.filter((_, j) => j !== i))}
                          className="p-1 text-red-400 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <select value={d.time_period}
                        onChange={(e) => setDrafts(prev => prev.map((x, j) => j === i ? { ...x, time_period: e.target.value } : x))}
                        className="p-2 border border-gray-300 rounded-lg text-sm bg-white">
                        {TIME_PERIODS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                      </select>
                      <select value={d.behavior_category}
                        onChange={(e) => setDrafts(prev => prev.map((x, j) => j === i ? { ...x, behavior_category: e.target.value } : x))}
                        className="p-2 border border-gray-300 rounded-lg text-sm bg-white">
                        {BEHAVIOR_CATS.map(b => <option key={b.value} value={b.value}>{b.label}</option>)}
                      </select>
                    </div>
                    <input value={d.current_routine}
                      onChange={(e) => setDrafts(prev => prev.map((x, j) => j === i ? { ...x, current_routine: e.target.value } : x))}
                      placeholder="เดิม: กิจวัตรที่ทำอยู่" className="w-full p-2 border border-gray-300 rounded-lg text-sm" />
                    <input value={d.want_to_try}
                      onChange={(e) => setDrafts(prev => prev.map((x, j) => j === i ? { ...x, want_to_try: e.target.value } : x))}
                      placeholder="อยากลอง: สิ่งที่อยากปรับ" className="w-full p-2 border border-gray-300 rounded-lg text-sm" />
                    <div className="flex gap-2">
                      {INTERESTS.map(it => (
                        <button key={it.value}
                          onClick={() => setDrafts(prev => prev.map((x, j) => j === i ? { ...x, interest_level: it.value } : x))}
                          className={`px-3 py-1 rounded-full text-xs font-bold border ${
                            d.interest_level === it.value ? it.cls + ' border-current' : 'bg-white text-gray-400 border-gray-200'
                          }`}>
                          {it.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <button onClick={() => setDrafts(prev => [...prev, emptyDraft()])}
                className="mt-3 flex items-center gap-1 px-3 py-1.5 bg-teal-100 text-teal-700 rounded-lg text-sm font-medium hover:bg-teal-200">
                <Plus className="w-4 h-4" /> เพิ่มโอกาส
              </button>
            </div>

            {/* ส่วนที่ 4: ข้อจำกัด */}
            <div className="bg-white rounded-xl shadow-sm border p-5">
              <h3 className="font-bold text-gray-800 mb-1">4. ข้อจำกัดหรือสิ่งที่อยากให้เจ้าหน้าที่ช่วย</h3>
              <textarea value={limitations} onChange={(e) => setLimitations(e.target.value)} rows={2}
                placeholder="บันทึกเพิ่มเติม (ถ้ามี)" className="w-full p-3 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-teal-500" />
            </div>

            <button onClick={handleCreate} disabled={saving}
              className="w-full py-3 bg-gradient-to-r from-teal-500 to-emerald-500 text-white rounded-xl font-bold flex items-center justify-center gap-2 hover:from-teal-600 hover:to-emerald-600 disabled:opacity-50 shadow-lg">
              {saving ? <><Loader2 className="w-5 h-5 animate-spin" /> กำลังบันทึก...</> : <><Send className="w-5 h-5" /> บันทึกและส่งให้เจ้าหน้าที่</>}
            </button>
          </>
        )}

        {/* ===== MODE: view / review / agree ===== */}
        {mode !== 'create' && latest && (
          <>
            {/* ส่วนที่ 1+2+4: อ่าน */}
            <div className="bg-white rounded-xl shadow-sm border p-5 space-y-4">
              <h3 className="font-bold text-gray-800 flex items-center gap-2">
                <FileText className="w-4 h-4 text-teal-600" /> บันทึกวิถีชีวิต ({formatThaiDate(latest.created_at)})
              </h3>
              {latest.worksheet_image_url && (
                <img src={latest.worksheet_image_url} alt="ใบงานตารางชีวิต"
                  className="w-full max-h-96 object-contain rounded-lg border border-gray-200" />
              )}
              <div>
                <p className="text-xs font-semibold text-gray-500 mb-1">สรุปวิถีชีวิต</p>
                <p className="text-sm text-gray-800 bg-gray-50 p-3 rounded-lg whitespace-pre-wrap">
                  {latest.lifestyle_summary || '—'}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-gray-500 mb-1">ข้อจำกัด / อยากให้ช่วย</p>
                <p className="text-sm text-gray-800 bg-gray-50 p-3 rounded-lg whitespace-pre-wrap">
                  {latest.limitations || '—'}
                </p>
              </div>
            </div>

            {/* ส่วนที่ 3: โอกาส */}
            <div className="bg-white rounded-xl shadow-sm border p-5">
              <h3 className="font-bold text-gray-800 mb-3 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-teal-600" /> โอกาสในการปรับพฤติกรรม ({latestOpps.length} รายการ)
              </h3>
              <div className="space-y-3">
                {latestOpps.map(o => {
                  const rev = edits[o.id]?.review_status ?? o.review_status;
                  const agr = edits[o.id]?.agreed ?? o.agreed;
                  const editable = mode === 'review' && (rev === 'pending' || rev === 'keep' || rev === 'edit' || rev === 'reject');
                  const agreeable = mode === 'agree' && (o.review_status === 'keep' || o.review_status === 'edit');
                  return (
                    <div key={o.id} className="border border-gray-200 rounded-lg p-4 space-y-2">
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <div className="flex gap-2 flex-wrap">
                          <span className="px-2 py-0.5 bg-teal-100 text-teal-700 rounded-full text-xs font-bold">{tpLabel(o.time_period)}</span>
                          <span className="px-2 py-0.5 bg-purple-100 text-purple-700 rounded-full text-xs font-bold">{bcLabel(o.behavior_category)}</span>
                          {INTERESTS.map(it => it.value === o.interest_level && (
                            <span key={it.value} className={`px-2 py-0.5 rounded-full text-xs font-bold ${it.cls}`}>{it.label}</span>
                          ))}
                          <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${REVIEW_UI[rev]?.cls || REVIEW_UI.pending.cls}`}>
                            {REVIEW_UI[rev]?.label || 'รอทบทวน'}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${AGREE_UI[agr]?.cls || AGREE_UI.pending.cls}`}>
                            {AGREE_UI[agr]?.label || 'รอข้อตกลง'}
                          </span>
                        </div>
                      </div>
                      <p className="text-sm text-gray-700"><span className="text-gray-400">เดิม:</span> {o.current_routine}</p>
                      <p className="text-sm text-gray-800"><span className="text-gray-400">อยากลอง:</span> {o.want_to_try}</p>

                      {/* จนท. ปรับเป้าหมาย */}
                      {editable && (
                        <div className="border-t border-gray-100 pt-2 space-y-2">
                          <div className="flex gap-2">
                            {(['keep', 'edit', 'reject'] as const).map(r => (
                              <button key={r} onClick={() => setEdits(prev => ({ ...prev, [o.id]: { ...prev[o.id], review_status: r } }))}
                                className={`px-3 py-1 rounded-lg text-xs font-bold border ${
                                  rev === r ? (r === 'keep' ? 'bg-green-500 text-white border-green-500' : r === 'edit' ? 'bg-blue-500 text-white border-blue-500' : 'bg-red-500 text-white border-red-500')
                                  : 'bg-white text-gray-600 border-gray-300 hover:bg-gray-50'
                                }`}>
                                {r === 'keep' ? 'รับไว้' : r === 'edit' ? 'ปรับ' : 'ไม่รับ'}
                              </button>
                            ))}
                          </div>
                          {rev !== 'reject' && (
                            <div className="flex gap-2 flex-wrap">
                              <input type="number" min={0} max={7} placeholder="ครั้ง/สัปดาห์"
                                value={edits[o.id]?.target_freq_per_week ?? o.target_freq_per_week ?? ''}
                                onChange={(e) => setEdits(prev => ({ ...prev, [o.id]: { ...prev[o.id], target_freq_per_week: e.target.value ? Number(e.target.value) : null } }))}
                                className="w-28 p-2 border border-gray-300 rounded-lg text-sm" />
                              <input placeholder="หน่วย เช่น วัน/สัปดาห์, นาที/วัน"
                                value={edits[o.id]?.target_unit ?? o.target_unit ?? ''}
                                onChange={(e) => setEdits(prev => ({ ...prev, [o.id]: { ...prev[o.id], target_unit: e.target.value } }))}
                                className="flex-1 min-w-[160px] p-2 border border-gray-300 rounded-lg text-sm" />
                              <input placeholder="เหตุผลที่ปรับ (ถ้ามี)"
                                value={edits[o.id]?.target_note ?? o.target_note ?? ''}
                                onChange={(e) => setEdits(prev => ({ ...prev, [o.id]: { ...prev[o.id], target_note: e.target.value } }))}
                                className="w-full p-2 border border-gray-300 rounded-lg text-sm" />
                            </div>
                          )}
                        </div>
                      )}

                      {/* ยืนยันข้อตกลง */}
                      {agreeable && (
                        <div className="border-t border-gray-100 pt-2 flex items-center gap-2 flex-wrap">
                          <span className="text-xs text-gray-500">ผู้รับบริการ:</span>
                          {(['yes', 'no'] as const).map(a => (
                            <button key={a} onClick={() => setEdits(prev => ({ ...prev, [o.id]: { ...prev[o.id], agreed: a } }))}
                              className={`px-3 py-1 rounded-lg text-xs font-bold border flex items-center gap-1 ${
                                agr === a ? (a === 'yes' ? 'bg-green-500 text-white border-green-500' : 'bg-red-500 text-white border-red-500')
                                : 'bg-white text-gray-500 border-gray-300'
                              }`}>
                              {a === 'yes' ? <><CheckCircle2 className="w-3 h-3" /> ตกลง</> : <><XCircle className="w-3 h-3" /> ไม่ตกลง</>}
                            </button>
                          ))}
                          <input placeholder="ความเห็นผู้รับบริการ (ถ้ามี)"
                            value={edits[o.id]?.agreed_note ?? o.agreed_note ?? ''}
                            onChange={(e) => setEdits(prev => ({ ...prev, [o.id]: { ...prev[o.id], agreed_note: e.target.value } }))}
                            className="flex-1 min-w-[180px] p-2 border border-gray-300 rounded-lg text-sm" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {mode === 'review' && (
                <button onClick={handleReview} disabled={saving}
                  className="mt-4 w-full py-3 bg-gradient-to-r from-blue-500 to-indigo-500 text-white rounded-xl font-bold flex items-center justify-center gap-2 hover:from-blue-600 hover:to-indigo-600 disabled:opacity-50">
                  {saving ? <><Loader2 className="w-5 h-5 animate-spin" /> กำลังบันทึก...</> : <><Pencil className="w-5 h-5" /> บันทึกการทบทวน → ส่งให้ผู้รับบริการยืนยัน</>}
                </button>
              )}
              {mode === 'agree' && (
                <button onClick={handleAgree} disabled={saving}
                  className="mt-4 w-full py-3 bg-gradient-to-r from-green-500 to-emerald-500 text-white rounded-xl font-bold flex items-center justify-center gap-2 hover:from-green-600 hover:to-emerald-600 disabled:opacity-50">
                  {saving ? <><Loader2 className="w-5 h-5 animate-spin" /> กำลังบันทึก...</> : <><Handshake className="w-5 h-5" /> ยืนยันข้อตกลงร่วมกัน</>}
                </button>
              )}
            </div>

            {/* ประวัติ session เก่า */}
            {sessions.length > 1 && (
              <div className="bg-white rounded-xl shadow-sm border p-5">
                <h3 className="font-bold text-gray-800 mb-3">บันทึกย้อนหลัง ({sessions.length} ครั้ง)</h3>
                {sessions.slice(1).map(s => (
                  <div key={s.id} className="flex items-center justify-between py-2 border-b border-gray-100 last:border-0 text-sm">
                    <span className="text-gray-600">{formatThaiDate(s.created_at)}</span>
                    <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${STATUS_UI[s.status]?.cls || 'bg-gray-100'}`}>
                      {STATUS_UI[s.status]?.label || s.status}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* ปุ่มเพิ่มรอบใหม่ (เมื่อ agreed แล้ว) */}
            {mode === 'view' && latest.status === 'agreed' && (
              <button onClick={() => { setSessions([]); setOpportunities([]); }}
                className="w-full py-3 bg-white border-2 border-dashed border-teal-300 text-teal-700 rounded-xl font-bold hover:bg-teal-50">
                + บันทึกตารางชีวิตรอบใหม่
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default function LifestylePage() {
  return <LifestyleContent />;
}