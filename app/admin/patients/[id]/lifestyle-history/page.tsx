// app/admin/patients/[id]/lifestyle-history/page.tsx
// ✅ สร้างใหม่ — 25 ธ.ค. 2569: ดูบันทึกตารางชีวิตย้อนหลัง
//    - แสดง sessions ทั้งหมดเรียงจากใหม่ → เก่า
//    - แต่ละ session: ภาพใบงาน + สรุปวิถีชีวิต + ข้อจำกัด + ตารางโอกาส
//    - แสดงสถานะ (submitted/reviewed/agreed) + วันที่
//    - กดดูรายละเอียดได้ (link ไปหน้า /lifestyle)
'use client';
import { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase/client';
import { checkSession, isSuperAdmin, getAccessibleHospitalIds } from '@/lib/supabase/queries';
import {
  ArrowLeft, Loader2, AlertCircle, Clock, FileText, Users, ShieldCheck,
  ClipboardCheck, Handshake, Calendar, Eye, Image as ImageIcon,
  CheckCircle2, XCircle, MinusCircle
} from 'lucide-react';

// ============================================================
// 🧰 Constants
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
const INTERESTS: Record<string, { label: string; cls: string }> = {
  want_to_try: { label: 'อยากลอง', cls: 'bg-green-100 text-green-700' },
  thinking: { label: 'ขอคิดดูก่อน', cls: 'bg-yellow-100 text-yellow-700' },
  not_ready: { label: 'ยังไม่พร้อม', cls: 'bg-gray-100 text-gray-600' },
};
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
  const days = ['อา.','จ.','อ.','พ.','พฤ.','ศ.','ส.'];
  return `${days[date.getDay()]} ${date.getDate()} ${m[date.getMonth()]} ${date.getFullYear() + 543}`;
};

const formatThaiDateTime = (d: string | null | undefined) => {
  if (!d) return '-';
  const date = new Date(d);
  if (isNaN(date.getTime())) return '-';
  const m = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
  return `${date.getDate()} ${m[date.getMonth()]} ${date.getFullYear() + 543} ${String(date.getHours()).padStart(2,'0')}:${String(date.getMinutes()).padStart(2,'0')} น.`;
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

// ============================================================
// 🖥️ LifestyleHistoryContent
// ============================================================
function LifestyleHistoryContent() {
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
  const [errorDetail, setErrorDetail] = useState('');
  const [expandedSessions, setExpandedSessions] = useState<Set<string>>(new Set());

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
      const { data: prof, error: e1 } = await supabase
        .from('profiles').select('*').eq('id', patientId).maybeSingle();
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

      // โหลด sessions + opportunities ผ่าน API route
      const res = await fetch(`/api/admin/lifestyle?patientId=${patientId}&userId=${user.id}`);
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'โหลดไม่สำเร็จ');
      setSessions(data.sessions || []);
      setOpportunities(data.opportunities || []);
      
      // ขยาย session แรกอัตโนมัติ
      if (data.sessions && data.sessions.length > 0) {
        setExpandedSessions(new Set([data.sessions[0].id]));
      }
      setErrorDetail('');
    } catch (e: any) {
      console.error('❌ [LifestyleHistory]', e);
      setErrorDetail(e?.message || String(e));
    } finally { setLoading(false); }
  }, [user, patientId]);

  useEffect(() => { load(); }, [load]);

  const handleBack = () => {
    if (fromParam === 'care-pathway') router.push(`/admin/patients/${patientId}/care-pathway`);
    else router.push(`/admin/patients/${patientId}`);
  };

  const toggleSession = (id: string) => {
    setExpandedSessions(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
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
              <FileText className="w-5 h-5 text-white" />
            </div>
            <div className="flex-1 min-w-0">
              <h1 className="text-xl font-bold text-gray-800">บันทึกตารางชีวิตย้อนหลัง</h1>
              <p className="text-xs text-gray-500">
                {patient.first_name} {patient.last_name} | HN: {patient.hospital_number || '-'} | {patient.pam_level || 'L2'}
              </p>
            </div>
            <span className="px-3 py-1 bg-teal-100 text-teal-700 rounded-full text-xs font-bold">
              {sessions.length} บันทึก
            </span>
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 py-6 space-y-4">
        {sessions.length === 0 ? (
          <div className="text-center py-12 bg-white rounded-xl border border-dashed">
            <AlertCircle className="w-12 h-12 mx-auto mb-3 text-gray-300" />
            <p className="text-gray-500 mb-4">ยังไม่มีบันทึกตารางชีวิต</p>
            <button
              onClick={() => router.push(`/admin/patients/${patientId}/lifestyle?from=care-pathway`)}
              className="px-4 py-2 bg-teal-500 text-white rounded-lg hover:bg-teal-600"
            >
              + บันทึกครั้งแรก
            </button>
          </div>
        ) : (
          sessions.map((session, idx) => {
            const sessionOpps = opportunities.filter(o => o.session_id === session.id);
            const isExpanded = expandedSessions.has(session.id);
            const statusUI = STATUS_UI[session.status] || STATUS_UI.submitted;
            const StatusIcon = statusUI.icon;
            const agreedCount = sessionOpps.filter(o => o.agreed === 'yes').length;
            const rejectedCount = sessionOpps.filter(o => o.review_status === 'reject').length;
            const pendingCount = sessionOpps.filter(o => o.review_status === 'pending').length;

            return (
              <div key={session.id} className="bg-white rounded-xl shadow-sm border overflow-hidden">
                {/* Session Header */}
                <button
                  onClick={() => toggleSession(session.id)}
                  className="w-full p-4 text-left hover:bg-gray-50 transition-colors"
                >
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <div className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                        session.status === 'agreed' ? 'bg-green-100' :
                        session.status === 'reviewed' ? 'bg-blue-100' : 'bg-amber-100'
                      }`}>
                        <span className={`font-bold ${
                          session.status === 'agreed' ? 'text-green-700' :
                          session.status === 'reviewed' ? 'text-blue-700' : 'text-amber-700'
                        }`}>
                          {sessions.length - idx}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-gray-800">
                            บันทึกครั้งที่ {sessions.length - idx}
                          </span>
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold ${statusUI.cls}`}>
                            <StatusIcon className="w-3 h-3" />
                            {statusUI.label}
                          </span>
                        </div>
                        <p className="text-xs text-gray-500">
                          📅 {formatThaiDateTime(session.created_at)}
                          {session.agreed_at && ` · ✅ ตกลงเมื่อ ${formatThaiDate(session.agreed_at)}`}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right text-xs text-gray-500">
                        <div>{sessionOpps.length} โอกาส</div>
                        {session.status === 'agreed' && (
                          <div className="text-green-600 font-bold">{agreedCount} ตกลง</div>
                        )}
                      </div>
                      <span className="text-gray-400 text-lg">{isExpanded ? '▾' : '▸'}</span>
                    </div>
                  </div>
                </button>

                {/* Session Detail (expandable) */}
                {isExpanded && (
                  <div className="border-t border-gray-200 p-5 space-y-5">
                    {/* ส่วนที่ 1: ภาพใบงาน */}
                    {session.worksheet_image_url && (
                      <div>
                        <h4 className="text-sm font-bold text-gray-700 mb-2 flex items-center gap-2">
                          <ImageIcon className="w-4 h-4 text-teal-600" /> ภาพใบงานตารางชีวิต
                        </h4>
                        <img
                          src={session.worksheet_image_url}
                          alt="ใบงานตารางชีวิต"
                          className="w-full max-h-96 object-contain rounded-lg border border-gray-200 cursor-pointer hover:opacity-90"
                          onClick={() => window.open(session.worksheet_image_url, '_blank')}
                        />
                      </div>
                    )}

                    {/* ส่วนที่ 2: สรุปวิถีชีวิต */}
                    {session.lifestyle_summary && (
                      <div>
                        <h4 className="text-sm font-bold text-gray-700 mb-2 flex items-center gap-2">
                          <FileText className="w-4 h-4 text-teal-600" /> สรุปวิถีชีวิต
                        </h4>
                        <p className="text-sm text-gray-800 bg-gray-50 p-3 rounded-lg whitespace-pre-wrap border border-gray-200">
                          {session.lifestyle_summary}
                        </p>
                      </div>
                    )}

                    {/* ส่วนที่ 4: ข้อจำกัด */}
                    {session.limitations && (
                      <div>
                        <h4 className="text-sm font-bold text-gray-700 mb-2 flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 text-amber-600" /> ข้อจำกัด / อยากให้ช่วย
                        </h4>
                        <p className="text-sm text-gray-800 bg-amber-50 p-3 rounded-lg whitespace-pre-wrap border border-amber-200">
                          {session.limitations}
                        </p>
                      </div>
                    )}

                    {/* ส่วนที่ 3: โอกาส */}
                    {sessionOpps.length > 0 && (
                      <div>
                        <h4 className="text-sm font-bold text-gray-700 mb-3 flex items-center gap-2">
                          <ShieldCheck className="w-4 h-4 text-teal-600" />
                          โอกาสในการปรับพฤติกรรม ({sessionOpps.length} รายการ)
                        </h4>
                        <div className="space-y-3">
                          {sessionOpps.map((o, oi) => {
                            const interestUI = INTERESTS[o.interest_level] || INTERESTS.want_to_try;
                            const reviewUI = REVIEW_UI[o.review_status] || REVIEW_UI.pending;
                            const agreeUI = AGREE_UI[o.agreed] || AGREE_UI.pending;
                            return (
                              <div key={o.id} className="border border-gray-200 rounded-lg p-4 space-y-2">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-xs font-bold text-gray-500">#{oi + 1}</span>
                                    <span className="px-2 py-0.5 bg-teal-100 text-teal-700 rounded-full text-xs font-bold">
                                      {tpLabel(o.time_period)}
                                    </span>
                                    <span className="px-2 py-0.5 bg-purple-100 text-purple-700 rounded-full text-xs font-bold">
                                      {bcLabel(o.behavior_category)}
                                    </span>
                                    <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${interestUI.cls}`}>
                                      {interestUI.label}
                                    </span>
                                  </div>
                                  <div className="flex gap-1 flex-wrap">
                                    <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${reviewUI.cls}`}>
                                      {reviewUI.label}
                                    </span>
                                    <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${agreeUI.cls}`}>
                                      {agreeUI.label}
                                    </span>
                                  </div>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-sm">
                                  <div>
                                    <span className="text-gray-400 text-xs">เดิม:</span>
                                    <p className="text-gray-700">{o.current_routine}</p>
                                  </div>
                                  <div>
                                    <span className="text-gray-400 text-xs">อยากลอง:</span>
                                    <p className="text-gray-800 font-medium">{o.want_to_try}</p>
                                  </div>
                                </div>
                                {/* จนท. ปรับเป้าหมาย */}
                                {(o.review_status === 'keep' || o.review_status === 'edit') && o.target_freq_per_week && (
                                  <div className="bg-blue-50 border border-blue-200 rounded-lg p-2 text-xs">
                                    <span className="text-blue-700 font-bold">🎯 เป้าหมายที่เสนอ:</span>
                                    <span className="text-blue-800 ml-2">
                                      {o.target_freq_per_week} {o.target_unit || 'ครั้ง/สัปดาห์'}
                                    </span>
                                    {o.target_note && <span className="text-blue-600 ml-2">({o.target_note})</span>}
                                  </div>
                                )}
                                {o.review_status === 'reject' && (
                                  <div className="bg-red-50 border border-red-200 rounded-lg p-2 text-xs text-red-700">
                                    ❌ ไม่รับเข้าข้อตกลง
                                    {o.target_note && <span className="ml-2">({o.target_note})</span>}
                                  </div>
                                )}
                                {/* ผู้รับบริการยืนยัน */}
                                {o.agreed === 'yes' && (
                                  <div className="bg-green-50 border border-green-200 rounded-lg p-2 text-xs">
                                    <span className="text-green-700 font-bold">✅ ตกลง:</span>
                                    {o.agreed_note && <span className="text-green-800 ml-2">{o.agreed_note}</span>}
                                  </div>
                                )}
                                {o.agreed === 'no' && (
                                  <div className="bg-red-50 border border-red-200 rounded-lg p-2 text-xs">
                                    <span className="text-red-700 font-bold">❌ ไม่ตกลง:</span>
                                    {o.agreed_note && <span className="text-red-800 ml-2">{o.agreed_note}</span>}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* ปุ่มดู/แก้ไข (link ไปหน้า /lifestyle) */}
                    <div className="flex gap-2 pt-3 border-t border-gray-100">
                      <button
                        onClick={() => router.push(`/admin/patients/${patientId}/lifestyle?from=care-pathway`)}
                        className="flex items-center gap-2 px-4 py-2 bg-teal-500 text-white rounded-lg hover:bg-teal-600 text-sm"
                      >
                        <Eye className="w-4 h-4" />
                        {session.status === 'agreed' ? 'ดูข้อตกลง' : 'ทบทวน/ดำเนินการต่อ'}
                      </button>
                      {session.status !== 'agreed' && (
                        <button
                          onClick={() => router.push(`/admin/patients/${patientId}/lifestyle?from=care-pathway`)}
                          className="flex items-center gap-2 px-4 py-2 bg-white border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 text-sm"
                        >
                          <FileText className="w-4 h-4" />
                          ดำเนินการต่อ
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}

        {/* ปุ่มบันทึกใหม่ (ถ้ามี sessions แล้ว) */}
        {sessions.length > 0 && (
          <button
            onClick={() => router.push(`/admin/patients/${patientId}/lifestyle?from=care-pathway`)}
            className="w-full py-3 bg-white border-2 border-dashed border-teal-300 text-teal-700 rounded-xl font-bold hover:bg-teal-50 flex items-center justify-center gap-2"
          >
            + บันทึกตารางชีวิตรอบใหม่
          </button>
        )}
      </div>
    </div>
  );
}

export default function LifestyleHistoryPage() {
  return <LifestyleHistoryContent />;
}