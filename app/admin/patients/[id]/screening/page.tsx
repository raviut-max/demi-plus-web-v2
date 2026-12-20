// app/admin/patients/[id]/screening/page.tsx
// ✅ v2 — 16 ธ.ค. 2569: เปลี่ยน "ผู้ป่วย"→"ผู้รับบริการ" + "PAM Level"→"ระดับความพร้อม"
// ✅ ใช้ readinessBadgeClass/Text helper (สีตามเอกสาร)
// ✅ คงฟีเจอร์เดิมครบ: เลือกแบบประเมิน (PAM/PROMs/Confidence), บันทึก, แสดงผล
'use client';
import { useEffect, useState, Suspense } from 'react';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase/client';
import {
  checkSession,
  isSuperAdmin,
  getAccessibleHospitalIds,
} from '@/lib/supabase/queries';
import {
  ArrowLeft, Loader2, AlertCircle, CheckCircle, FileText,
  UserCheck, Heart, Activity, LogOut, Building2,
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

// ============================================================
// 🧩 Types
// ============================================================
interface Patient {
  id: string;
  first_name: string;
  last_name: string;
  hospital_number: string;
  pam_level?: string;
  zone?: string;
  hospital_id?: string;
  coach_id?: string | null;
  hospitals?: { id: string; name: string; type?: string } | null;
}

type ScreeningType = 'pam' | 'proms' | 'confidence';

interface ScreeningResult {
  pam_level: string;
  pam_score: number;
  zone: string;
  reason: string;
}

// ============================================================
// 🖥️ ScreeningContent
// ============================================================
function ScreeningContent() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const patientId = params.id as string;
  const fromParam = searchParams.get('from');

  const [user, setUser] = useState<any>(null);
  const [patient, setPatient] = useState<Patient | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorState, setErrorState] = useState<'none' | 'notfound' | 'denied'>('none');
  const [errorDetail, setErrorDetail] = useState('');

  const [screeningType, setScreeningType] = useState<ScreeningType>('pam');
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<ScreeningResult | null>(null);

  // ===== PAM Questions (13 ข้อ — ใช้ 5 ข้อหลักตามมาตรฐาน PAM-13) =====
  const pamQuestions = [
    'ฉันรู้ว่าเมื่อไหร่ต้องขอความช่วยเหลือจากผู้เชี่ยวชาญทางการแพทย์',
    'ฉันรู้ว่าเมื่อไหร่ต้องไปพบแพทย์ และเมื่อไหร่สามารถจัดการปัญหาสุขภาพด้วยตัวเองได้',
    'ฉันเข้าใจว่าทำไมฉันจึงต้องทำกิจกรรมทางกาย',
    'ฉันเข้าใจว่าทำไมฉันจึงต้องกินอาหารที่มีประโยชน์',
    'ฉันเข้าใจว่าทำไมฉันจึงต้องกินยาตามที่แพทย์สั่ง',
  ];

  // ===== PROMs Questions (4 ข้อ) =====
  const promsQuestions = [
    'สุขภาพโดยรวมตอนนี้ดี สามารถใช้ชีวิตประจำวันได้สบายๆ',
    'ช่วงนี้ฉันค่อนข้างสบายใจ ไม่ค่อยกังวลในเรื่องต่างๆ ทั้งเรื่องโรค และเรื่องอื่นๆในชีวิต',
    'ฉันสามารถทำตามแผนดูแลตนเองได้',
    'ฉันไม่มีอาการหรือความผิดปกติที่ตา(ตาพร่ามัว) หรือเท้าเป็นแผล',
  ];

  // ===== Confidence Question (1 ข้อ) =====
  const confidenceQuestion = 'คุณมั่นใจแค่ไหนว่าจะสามารถดูแลสุขภาพของตนเองได้ตามแผน?';

  useEffect(() => {
    const userData = checkSession();
    if (!userData) { router.push('/admin/login'); return; }
    if (!['admin', 'doctor', 'helper', 'osm'].includes(userData.role)) {
      alert('ไม่มีสิทธิ์เข้าถึง'); router.push('/admin/login'); return;
    }
    setUser(userData);
    loadPatient(patientId, userData);
  }, [patientId, router]);

  const loadPatient = async (pid: string, userData: any) => {
    try {
      setLoading(true);
      const { data: prof, error: e1 } = await supabase
        .from('profiles')
        .select('id, first_name, last_name, hospital_number, pam_level, zone, hospital_id, coach_id, hospitals:hospital_id(id, name, type)')
        .eq('id', pid)
        .maybeSingle();
      if (e1) throw new Error('profiles: ' + e1.message);
      if (!prof) {
        setErrorDetail(`ไม่พบผู้รับบริการ id: ${pid}`);
        setErrorState('notfound');
        return;
      }
      if (!isSuperAdmin(userData)) {
        const ids = await getAccessibleHospitalIds(userData.id);
        if (prof.hospital_id && !ids.includes(prof.hospital_id)) {
          setErrorState('denied');
          return;
        }
      }
      setPatient(prof as Patient);
      setErrorState('none');
      setErrorDetail('');
    } catch (e: any) {
      console.error('❌ [loadPatient]', e);
      setErrorDetail(e?.message || String(e));
      setErrorState('notfound');
    } finally {
      setLoading(false);
    }
  };

  const handleAnswer = (qIndex: number, value: number) => {
    setAnswers(prev => ({ ...prev, [qIndex]: value }));
  };

  const calculatePAM = (): ScreeningResult => {
    const values = Object.values(answers);
    const total = values.reduce((sum, v) => sum + v, 0);
    const avg = total / values.length;

    let level = 'L1';
    let zone = 'Red Zone';
    let reason = 'ยังไม่ยอมรับ/ไม่มั่นใจ';

    if (avg >= 3.5) {
      level = 'L4';
      zone = 'Green Zone';
      reason = 'มีความพร้อมสูงสุด';
    } else if (avg >= 2.8) {
      level = 'L3';
      zone = 'Green Zone';
      reason = 'มีความพร้อมสูง';
    } else if (avg >= 2.0) {
      level = 'L2';
      zone = 'Yellow Zone';
      reason = 'มีความพร้อมปานกลาง';
    }

    return { pam_level: level, pam_score: total, zone, reason };
  };

  const calculatePROMs = (): ScreeningResult => {
    const values = Object.values(answers);
    const total = values.reduce((sum, v) => sum + v, 0);

    let zone = 'Red Zone';
    if (total >= 18) zone = 'Green Zone';
    else if (total >= 12) zone = 'Yellow Zone';

    return {
      pam_level: patient?.pam_level || 'L0',
      pam_score: total,
      zone,
      reason: `PROMs total: ${total}/24`,
    };
  };

  const calculateConfidence = (): ScreeningResult => {
    const score = answers[0] || 0;
    return {
      pam_level: patient?.pam_level || 'L0',
      pam_score: score,
      zone: patient?.zone || 'Green Zone',
      reason: `Confidence: ${score}/10`,
    };
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      let screeningResult: ScreeningResult;
      if (screeningType === 'pam') screeningResult = calculatePAM();
      else if (screeningType === 'proms') screeningResult = calculatePROMs();
      else screeningResult = calculateConfidence();

      // บันทึก screening
      const { error: scrError } = await supabase.from('screenings').insert({
        user_id: patientId,
        screening_type: screeningType,
        screening_date: new Date().toISOString().split('T')[0],
        pam_total_score: screeningResult.pam_score,
        pam_level_result: screeningResult.pam_level,
        proms_zone: screeningResult.zone,
        confidence_score: screeningType === 'confidence' ? screeningResult.pam_score : null,
        created_by: user?.id,
      });
      if (scrError) throw scrError;

      // อัปเดต profiles (เฉพาะ PAM)
      if (screeningType === 'pam') {
        await supabase.from('profiles').update({
          pam_level: screeningResult.pam_level,
          zone: screeningResult.zone,
          pam_score: screeningResult.pam_score,
          updated_at: new Date().toISOString(),
        }).eq('id', patientId);
      } else if (screeningType === 'proms') {
        await supabase.from('profiles').update({
          zone: screeningResult.zone,
          updated_at: new Date().toISOString(),
        }).eq('id', patientId);
      }

      setResult(screeningResult);
      alert('✅ บันทึกแบบประเมินสำเร็จ!');
    } catch (e: any) {
      console.error('❌ [submit]', e);
      alert('❌ บันทึกไม่สำเร็จ: ' + (e?.message || ''));
    } finally {
      setSubmitting(false);
    }
  };

  const handleBack = () => {
    if (fromParam === 'care-pathway') {
      router.push(`/admin/patients/${patientId}/care-pathway`);
    } else {
      router.push(`/admin/patients/${patientId}`);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <Loader2 className="w-12 h-12 animate-spin text-blue-500" />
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
          {errorDetail && <p className="text-xs text-red-600 font-mono mb-4 break-all">{errorDetail}</p>}
          <button onClick={handleBack} className="px-6 py-2 bg-blue-500 text-white rounded-lg">กลับ</button>
        </div>
      </div>
    );
  }

  const currentQuestions = screeningType === 'pam' ? pamQuestions : screeningType === 'proms' ? promsQuestions : [confidenceQuestion];
  const maxScore = screeningType === 'pam' ? 5 * 4 : screeningType === 'proms' ? 4 * 6 : 10;

  return (
    <div className="min-h-screen bg-gray-50 pb-12">
      {/* Header */}
      <div className="bg-white shadow-sm border-b border-gray-200">
        <div className="max-w-5xl mx-auto px-4 py-6">
          <button onClick={handleBack} className="flex items-center gap-2 text-gray-600 hover:text-gray-800 mb-4">
            <ArrowLeft className="w-4 h-4" />
            {fromParam === 'care-pathway' ? 'กลับ Care Pathway' : 'กลับหน้าผู้รับบริการ'}
          </button>
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div>
              <h1 className="text-3xl font-bold text-gray-800 flex items-center gap-3">
                <span className="bg-purple-100 text-purple-600 p-2 rounded-lg">
                  <FileText className="w-6 h-6" />
                </span>
                แบบประเมินผู้รับบริการ
              </h1>
              <p className="text-gray-600 mt-1">
                {patient.first_name} {patient.last_name} | HN: {patient.hospital_number} |{' '}
                <span className={`px-2 py-0.5 rounded-full text-sm font-semibold ${readinessBadgeClass(patient.pam_level)}`}>
                  ระดับความพร้อม: {readinessBadgeText(patient.pam_level)}
                </span>
              </p>
            </div>
            <button onClick={() => { logout(); router.push('/admin/login'); }} className="px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600">
              <LogOut className="w-4 h-4 inline mr-2" /> ออกจากระบบ
            </button>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 py-8 space-y-6">
        {/* เลือกประเภทแบบประเมิน */}
        <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-200">
          <h2 className="text-lg font-bold text-gray-800 mb-4">เลือกประเภทแบบประเมิน</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <button
              onClick={() => { setScreeningType('pam'); setAnswers({}); setResult(null); }}
              className={`p-4 rounded-xl border-2 text-center transition-all ${
                screeningType === 'pam' ? 'border-purple-500 bg-purple-50' : 'border-gray-200 hover:bg-gray-50'
              }`}
            >
              <UserCheck className="w-8 h-8 mx-auto mb-2 text-purple-600" />
              <p className="font-semibold text-gray-800">PAM</p>
              <p className="text-xs text-gray-500">วัดระดับความพร้อม</p>
            </button>
            <button
              onClick={() => { setScreeningType('proms'); setAnswers({}); setResult(null); }}
              className={`p-4 rounded-xl border-2 text-center transition-all ${
                screeningType === 'proms' ? 'border-blue-500 bg-blue-50' : 'border-gray-200 hover:bg-gray-50'
              }`}
            >
              <Heart className="w-8 h-8 mx-auto mb-2 text-blue-600" />
              <p className="font-semibold text-gray-800">PROMs</p>
              <p className="text-xs text-gray-500">วัดผลลัพธ์ด้านสุขภาพ</p>
            </button>
            <button
              onClick={() => { setScreeningType('confidence'); setAnswers({}); setResult(null); }}
              className={`p-4 rounded-xl border-2 text-center transition-all ${
                screeningType === 'confidence' ? 'border-green-500 bg-green-50' : 'border-gray-200 hover:bg-gray-50'
              }`}
            >
              <Activity className="w-8 h-8 mx-auto mb-2 text-green-600" />
              <p className="font-semibold text-gray-800">Confidence</p>
              <p className="text-xs text-gray-500">วัดความมั่นใจ</p>
            </button>
          </div>
        </div>

        {/* ฟอร์มแบบประเมิน */}
        {!result && (
          <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-200">
            <h2 className="text-lg font-bold text-gray-800 mb-4">
              {screeningType === 'pam' ? 'แบบประเมิน PAM (Patient Activation Measure)' :
               screeningType === 'proms' ? 'แบบประเมิน PROMs (Patient-Reported Outcome Measures)' :
               'แบบประเมินความมั่นใจ'}
            </h2>
            <div className="space-y-6">
              {currentQuestions.map((q, idx) => (
                <div key={idx} className="border-b border-gray-100 pb-4">
                  <p className="font-medium text-gray-800 mb-3">
                    {screeningType !== 'confidence' ? `${idx + 1}. ` : ''}{q}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {screeningType === 'confidence' ? (
                      Array.from({ length: 11 }, (_, i) => i).map(score => (
                        <button
                          key={score}
                          onClick={() => handleAnswer(0, score)}
                          className={`w-10 h-10 rounded-full text-sm font-bold transition-all ${
                            answers[0] === score
                              ? 'bg-green-500 text-white scale-110'
                              : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                          }`}
                        >
                          {score}
                        </button>
                      ))
                    ) : (
                      [1, 2, 3, 4].map(score => (
                        <button
                          key={score}
                          onClick={() => handleAnswer(idx, score)}
                          className={`px-4 py-2 rounded-lg text-sm font-bold transition-all ${
                            answers[idx] === score
                              ? 'bg-purple-500 text-white'
                              : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                          }`}
                        >
                          {score}
                        </button>
                      ))
                    )}
                  </div>
                </div>
              ))}
            </div>
            <button
              onClick={handleSubmit}
              disabled={submitting || Object.keys(answers).length < currentQuestions.length}
              className="w-full mt-6 py-4 bg-gradient-to-r from-purple-500 to-indigo-500 text-white font-bold rounded-xl hover:from-purple-600 hover:to-indigo-600 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {submitting ? <><Loader2 className="w-5 h-5 animate-spin" /> กำลังบันทึก...</> : <><CheckCircle className="w-5 h-5" /> บันทึกแบบประเมิน</>}
            </button>
          </div>
        )}

        {/* ผลลัพธ์ */}
        {result && (
          <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-200">
            <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
              <CheckCircle className="w-6 h-6 text-green-600" /> ผลการประเมิน
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-purple-50 border border-purple-200 rounded-lg p-4">
                <p className="text-sm text-purple-600 mb-1">ระดับความพร้อม</p>
                <p className={`text-2xl font-bold ${readinessBadgeClass(result.pam_level).replace('bg-', 'text-')}`}>
                  {readinessFullText(result.pam_level)}
                </p>
              </div>
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                <p className="text-sm text-blue-600 mb-1">Zone</p>
                <p className={`text-2xl font-bold ${
                  result.zone === 'Green Zone' ? 'text-green-600' :
                  result.zone === 'Yellow Zone' ? 'text-yellow-600' : 'text-red-600'
                }`}>
                  {result.zone}
                </p>
              </div>
              <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-4">
                <p className="text-sm text-indigo-600 mb-1">คะแนนรวม</p>
                <p className="text-2xl font-bold text-indigo-700">{result.pam_score} / {maxScore}</p>
              </div>
              <div className="bg-gray-50 border border-gray-200 rounded-lg p-4">
                <p className="text-sm text-gray-600 mb-1">เหตุผล</p>
                <p className="text-sm font-medium text-gray-800">{result.reason}</p>
              </div>
            </div>
            <button
              onClick={() => { setResult(null); setAnswers({}); }}
              className="w-full mt-6 py-3 bg-blue-500 text-white font-bold rounded-xl hover:bg-blue-600"
            >
              ทำแบบประเมินใหม่
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function PatientScreeningPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <Loader2 className="w-12 h-12 animate-spin text-blue-500" />
      </div>
    }>
      <ScreeningContent />
    </Suspense>
  );
}