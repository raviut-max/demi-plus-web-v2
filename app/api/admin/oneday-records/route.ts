// app/api/admin/oneday-records/route.ts
// POST: บันทึกกิจกรรมย้อนหลัง — ใช้ service role ข้าม RLS
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';

export async function POST(req: NextRequest) {
  const logs: string[] = [];
  try {
    const body = await req.json();
    const { patientId, recordDate, activityIds, userId } = body;

    logs.push(`[API] รับ request: patientId=${patientId}, date=${recordDate}, activities=${activityIds?.length ?? 0}, userId=${userId}`);

    // 1. Validate input
    if (!patientId || !recordDate || !Array.isArray(activityIds) || !userId) {
      logs.push('[API] ❌ input ไม่ครบ');
      return NextResponse.json({ success: false, error: 'ข้อมูลไม่ครบถ้วน', logs }, { status: 400 });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(recordDate)) {
      logs.push(`[API] ❌ รูปแบบวันที่ผิด: ${recordDate}`);
      return NextResponse.json({ success: false, error: 'รูปแบบวันที่ไม่ถูกต้อง (ใช้ YYYY-MM-DD)', logs }, { status: 400 });
    }

    // 2. Verify ผู้เรียกเป็น staff จริง
    logs.push('[API] ขั้น 1: verify caller...');
    const { data: caller, error: callerErr } = await supabaseAdmin
      .from('users')
      .select('id, role')
      .eq('id', userId)
      .maybeSingle();
    if (callerErr) {
      logs.push(`[API] ❌ caller query error: ${callerErr.message}`);
      return NextResponse.json({ success: false, error: 'ตรวจสอบสิทธิ์ไม่สำเร็จ: ' + callerErr.message, logs }, { status: 500 });
    }
    if (!caller || !['admin', 'doctor', 'helper', 'osm'].includes(caller.role)) {
      logs.push(`[API] ❌ caller ไม่ผ่าน: ${JSON.stringify(caller)}`);
      return NextResponse.json({ success: false, error: 'ไม่มีสิทธิ์ (role ไม่ถูกต้อง)', logs }, { status: 403 });
    }
    logs.push(`[API] ✅ caller ผ่าน: role=${caller.role}`);

    // 3. Verify ผู้รับบริการมีอยู่จริง
    logs.push('[API] ขั้น 2: verify patient...');
    const { data: prof, error: profErr } = await supabaseAdmin
      .from('profiles')
      .select('id, hospital_id')
      .eq('id', patientId)
      .maybeSingle();
    if (profErr) {
      logs.push(`[API] ❌ patient query error: ${profErr.message}`);
      return NextResponse.json({ success: false, error: 'ตรวจสอบผู้รับบริการไม่สำเร็จ: ' + profErr.message, logs }, { status: 500 });
    }
    if (!prof) {
      logs.push(`[API] ❌ ไม่พบ patient id=${patientId}`);
      return NextResponse.json({ success: false, error: 'ไม่พบผู้รับบริการ', logs }, { status: 404 });
    }
    logs.push(`[API] ✅ patient ผ่าน: hospital_id=${prof.hospital_id}`);

    // 4. ลบ records เดิมของวันนั้น
    logs.push(`[API] ขั้น 3: delete records ของวันที่ ${recordDate}...`);
    const { error: delErr, count: delCount } = await supabaseAdmin
      .from('records')
      .delete({ count: 'exact' })
      .eq('user_id', patientId)
      .eq('record_date', recordDate);
    if (delErr) {
      logs.push(`[API] ❌ delete error: ${delErr.message}`);
      return NextResponse.json({ success: false, error: 'ลบข้อมูลเดิมไม่สำเร็จ: ' + delErr.message, logs }, { status: 500 });
    }
    logs.push(`[API] ✅ delete สำเร็จ: ลบ ${delCount ?? '?'} แถว`);

    // 5. Insert records ใหม่
    if (activityIds.length > 0) {
      logs.push(`[API] ขั้น 4: insert ${activityIds.length} records...`);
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
      const { error: insErr } = await supabaseAdmin
        .from('records')
        .insert(newRecords);
      if (insErr) {
        logs.push(`[API] ❌ insert error: ${insErr.message}`);
        return NextResponse.json({ success: false, error: 'บันทึกข้อมูลใหม่ไม่สำเร็จ: ' + insErr.message, logs }, { status: 500 });
      }
      logs.push(`[API] ✅ insert สำเร็จ: ${activityIds.length} แถว`);
    } else {
      logs.push('[API] ขั้น 4: skip insert (ไม่มีกิจกรรมที่ติ๊ก)');
    }

    logs.push('[API] ✅ เสร็จสิ้นทั้งหมด');
    return NextResponse.json({
      success: true,
      deleted: delCount ?? 0,
      inserted: activityIds.length,
      logs,
    });
  } catch (e: any) {
    logs.push(`[API] ❌ exception: ${e?.message || String(e)}`);
    console.error('❌ [oneday-records API]', e);
    return NextResponse.json({ success: false, error: e?.message || 'บันทึกไม่สำเร็จ', logs }, { status: 500 });
  }
}