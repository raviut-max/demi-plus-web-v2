// app/api/admin/oneday-records/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';

export async function POST(req: NextRequest) {
  const logs: string[] = [];
  try {
    const { patientId, recordDate, activityIds, userId } = await req.json();
    logs.push(`[API] รับ request: patientId=${patientId}, date=${recordDate}, activities=${activityIds?.length ?? 0}`);

    // 1. Validate
    if (!patientId || !recordDate || !Array.isArray(activityIds) || !userId) {
      return NextResponse.json({ success: false, error: 'ข้อมูลไม่ครบถ้วน', logs }, { status: 400 });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(recordDate)) {
      return NextResponse.json({ success: false, error: 'รูปแบบวันที่ไม่ถูกต้อง', logs }, { status: 400 });
    }

    // 2. Verify caller เป็น staff
    logs.push('[API] ขั้น 1: verify caller...');
    const { data: caller, error: callerErr } = await supabaseAdmin
      .from('users').select('id, role').eq('id', userId).maybeSingle();
    if (callerErr || !caller || !['admin','doctor','helper','osm'].includes(caller.role)) {
      logs.push(`[API] ❌ caller ไม่ผ่าน: ${JSON.stringify(caller)}`);
      return NextResponse.json({ success: false, error: 'ไม่มีสิทธิ์', logs }, { status: 403 });
    }
    logs.push(`[API] ✅ caller ผ่าน: role=${caller.role}`);

    // 3. Delete records เดิมของวันนั้น (service role → ข้าม RLS)
    logs.push(`[API] ขั้น 2: delete records ของวันที่ ${recordDate}...`);
    const { error: delErr, count: delCount } = await supabaseAdmin
      .from('records').delete({ count: 'exact' })
      .eq('user_id', patientId).eq('record_date', recordDate);
    if (delErr) {
      logs.push(`[API] ❌ delete error: ${delErr.message}`);
      return NextResponse.json({ success: false, error: 'ลบข้อมูลเดิมไม่สำเร็จ: ' + delErr.message, logs }, { status: 500 });
    }
    logs.push(`[API] ✅ delete สำเร็จ: ลบ ${delCount ?? 0} แถว`);

    // 4. Insert records ใหม่
    if (activityIds.length > 0) {
      logs.push(`[API] ขั้น 3: insert ${activityIds.length} records...`);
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
      const { data: inserted, error: insErr } = await supabaseAdmin
        .from('records').insert(newRecords).select();
      if (insErr) {
        logs.push(`[API] ❌ insert error: ${insErr.message}`);
        return NextResponse.json({ success: false, error: 'บันทึกไม่สำเร็จ: ' + insErr.message, logs }, { status: 500 });
      }
      logs.push(`[API] ✅ insert สำเร็จ: ${inserted?.length ?? 0} แถว`);
    } else {
      logs.push('[API] ขั้น 3: skip insert (ไม่มีกิจกรรมที่ติ๊ก)');
    }

    logs.push('[API] ✅ เสร็จสิ้นทั้งหมด');
    return NextResponse.json({ success: true, deleted: delCount ?? 0, inserted: activityIds.length, logs });
  } catch (e: any) {
    logs.push(`[API] ❌ exception: ${e?.message || String(e)}`);
    return NextResponse.json({ success: false, error: e?.message || 'บันทึกไม่สำเร็จ', logs }, { status: 500 });
  }
}