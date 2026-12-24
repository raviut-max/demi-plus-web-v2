// app/api/admin/oneday-records/route.ts
// ✅ GET: โหลด records ของ patient (รองรับ startDate + endDate สำหรับ pagination)
// ✅ POST: บันทึกกิจกรรมย้อนหลัง (delete + insert)
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';

// ============================================================
// ✅ GET — โหลด records ของ patient (ข้าม RLS)
// ============================================================
export async function GET(req: NextRequest) {
  const logs: string[] = [];
  try {
    const { searchParams } = new URL(req.url);
    const patientId = searchParams.get('patientId');
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate'); // ✅ v11: รองรับ endDate
    const userId = searchParams.get('userId');

    logs.push(`[API GET] patientId=${patientId}, startDate=${startDate}, endDate=${endDate}, userId=${userId}`);

    if (!patientId || !startDate || !userId) {
      return NextResponse.json({ success: false, error: 'ข้อมูลไม่ครบ', logs }, { status: 400 });
    }

    // Verify caller เป็น staff
    const { data: caller, error: callerErr } = await supabaseAdmin
      .from('users')
      .select('id, role')
      .eq('id', userId)
      .maybeSingle();
    if (callerErr || !caller || !['admin', 'doctor', 'helper', 'osm'].includes(caller.role)) {
      return NextResponse.json({ success: false, error: 'ไม่มีสิทธิ์', logs }, { status: 403 });
    }

    // Query records (service role ข้าม RLS)
    let query = supabaseAdmin
      .from('records')
      .select('id, activity_id, record_date, is_completed, notes')
      .eq('user_id', patientId)
      .gte('record_date', startDate)
      .order('record_date', { ascending: false });

    // ✅ v11: ถ้ามี endDate → จำกัดช่วง (สำหรับ pagination ย้อนหลัง)
    if (endDate) {
      query = query.lte('record_date', endDate);
    }

    const { data: records, error: recErr } = await query;

    if (recErr) {
      logs.push(`[API GET] ❌ query error: ${recErr.message}`);
      return NextResponse.json({ success: false, error: recErr.message, logs }, { status: 500 });
    }

    logs.push(`[API GET] ✅ ได้ ${records?.length ?? 0} records`);
    return NextResponse.json({ success: true, records: records || [], logs });
  } catch (e: any) {
    logs.push(`[API GET] ❌ exception: ${e?.message || String(e)}`);
    return NextResponse.json({ success: false, error: e?.message || 'เกิดข้อผิดพลาด', logs }, { status: 500 });
  }
}

// ============================================================
// ✅ POST — บันทึกกิจกรรมย้อนหลัง (delete + insert)
// ============================================================
export async function POST(req: NextRequest) {
  const logs: string[] = [];
  try {
    const body = await req.json();
    const { patientId, recordDate, activityIds, userId } = body;

    logs.push(`[API POST] patientId=${patientId}, date=${recordDate}, activities=${activityIds?.length ?? 0}`);

    if (!patientId || !recordDate || !Array.isArray(activityIds) || !userId) {
      return NextResponse.json({ success: false, error: 'ข้อมูลไม่ครบถ้วน', logs }, { status: 400 });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(recordDate)) {
      return NextResponse.json({ success: false, error: 'รูปแบบวันที่ไม่ถูกต้อง', logs }, { status: 400 });
    }

    // Verify caller
    const { data: caller, error: callerErr } = await supabaseAdmin
      .from('users').select('id, role').eq('id', userId).maybeSingle();
    if (callerErr || !caller || !['admin', 'doctor', 'helper', 'osm'].includes(caller.role)) {
      return NextResponse.json({ success: false, error: 'ไม่มีสิทธิ์', logs }, { status: 403 });
    }

    // Delete records เดิมของวันนั้น
    const { error: delErr } = await supabaseAdmin
      .from('records').delete()
      .eq('user_id', patientId).eq('record_date', recordDate);
    if (delErr) {
      return NextResponse.json({ success: false, error: 'ลบข้อมูลเดิมไม่สำเร็จ: ' + delErr.message, logs }, { status: 500 });
    }
    logs.push('[API POST] ✅ delete สำเร็จ');

    // Insert records ใหม่
    if (activityIds.length > 0) {
      const now = new Date().toISOString();
      const newRecords = activityIds.map((actId: string) => ({
        user_id: patientId,
        activity_id: actId,
        record_date: recordDate,
        is_completed: true,
        notes: null,
        created_at: now,
        updated_at: now,
      }));
      const { error: insErr } = await supabaseAdmin.from('records').insert(newRecords);
      if (insErr) {
        return NextResponse.json({ success: false, error: 'บันทึกไม่สำเร็จ: ' + insErr.message, logs }, { status: 500 });
      }
      logs.push(`[API POST] ✅ insert ${activityIds.length} records`);
    }

    return NextResponse.json({ success: true, deleted: true, inserted: activityIds.length, logs });
  } catch (e: any) {
    logs.push(`[API POST] ❌ exception: ${e?.message || String(e)}`);
    return NextResponse.json({ success: false, error: e?.message || 'บันทึกไม่สำเร็จ', logs }, { status: 500 });
  }
}