// app/api/admin/lifestyle/route.ts
// ✅ Phase 1 — ใช้ service role (auth.uid()=null → ต้องข้าม RLS ผ่าน API)
//    GET   ?patientId=&userId=           → อ่าน sessions + opportunities
//    POST  {action:'create'|'review'|'agree', ...} → เขียน
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';

const STAFF_ROLES = ['admin', 'doctor', 'helper', 'osm'];
const TIME_PERIODS = ['morning', 'noon', 'afternoon', 'evening', 'night', 'other'];
const BEHAVIOR_CATS = ['reduce_carb', 'reduce_sugar', 'increase_protein', 'exercise', 'sleep', 'quit_smoke'];

async function verifyStaff(userId: string) {
  const { data, error } = await supabaseAdmin
    .from('users').select('id, role').eq('id', userId).maybeSingle();
  if (error || !data || !STAFF_ROLES.includes(data.role)) return null;
  return data;
}

// ============================================================
// GET — อ่านข้อมูลทั้งหมดของ patient
// ============================================================
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const patientId = searchParams.get('patientId');
    const userId = searchParams.get('userId');
    if (!patientId || !userId) return NextResponse.json({ success: false, error: 'ข้อมูลไม่ครบ' }, { status: 400 });

    const staff = await verifyStaff(userId);
    if (!staff) return NextResponse.json({ success: false, error: 'ไม่มีสิทธิ์' }, { status: 403 });

    const { data: sessions, error: e1 } = await supabaseAdmin
      .from('lifestyle_sessions')
      .select('*')
      .eq('user_id', patientId)
      .order('created_at', { ascending: false });
    if (e1) throw e1;

    const ids = (sessions || []).map((s: any) => s.id);
    let opps: any[] = [];
    if (ids.length > 0) {
      const { data, error: e2 } = await supabaseAdmin
        .from('lifestyle_opportunities')
        .select('*')
        .in('session_id', ids)
        .order('created_at', { ascending: true });
      if (e2) throw e2;
      opps = data || [];
    }

    return NextResponse.json({ success: true, sessions: sessions || [], opportunities: opps });
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e?.message || 'เกิดข้อผิดพลาด' }, { status: 500 });
  }
}

// ============================================================
// POST — create / review / agree
// ============================================================
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, userId } = body;

    const staff = await verifyStaff(userId);
    if (!staff) return NextResponse.json({ success: false, error: 'ไม่มีสิทธิ์' }, { status: 403 });

    // ---------- action: create (อสม./จนท. บันทึก) ----------
    if (action === 'create') {
      const { patientId, lifestyleSummary, limitations, opportunities, imageBase64 } = body;
      if (!patientId || !Array.isArray(opportunities)) {
        return NextResponse.json({ success: false, error: 'ข้อมูลไม่ครบ' }, { status: 400 });
      }

      // upload ภาพ (ถ้ามี) → แบบเดียวกับ dream
      let imageUrl: string | null = null;
      if (imageBase64 && typeof imageBase64 === 'string' && imageBase64.startsWith('data:')) {
        const res = await fetch(imageBase64);
        const buf = await res.arrayBuffer();
        const ext = imageBase64.includes('image/png') ? 'png' : 'jpg';
        const path = `${patientId}/worksheet-${Date.now()}.${ext}`;
        const { error: upErr } = await supabaseAdmin.storage
          .from('lifestyle').upload(path, buf, { contentType: `image/${ext}`, upsert: true });
        if (upErr) return NextResponse.json({ success: false, error: 'อัปโหลดภาพไม่สำเร็จ: ' + upErr.message }, { status: 500 });
        const { data: pub } = supabaseAdmin.storage.from('lifestyle').getPublicUrl(path);
        imageUrl = pub.publicUrl;
      }

      const { data: session, error: se } = await supabaseAdmin
        .from('lifestyle_sessions')
        .insert({
          user_id: patientId,
          created_by: userId,
          worksheet_image_url: imageUrl,
          lifestyle_summary: lifestyleSummary || null,
          limitations: limitations || null,
          status: 'submitted',
        })
        .select()
        .single();
      if (se || !session) return NextResponse.json({ success: false, error: 'สร้างบันทึกไม่สำเร็จ: ' + (se?.message || '') }, { status: 500 });

      // validate + insert opportunities
      const rows = opportunities
        .filter((o: any) => o.time_period && o.current_routine?.trim() && o.want_to_try?.trim() && o.behavior_category)
        .filter((o: any) => TIME_PERIODS.includes(o.time_period) && BEHAVIOR_CATS.includes(o.behavior_category))
        .map((o: any) => ({
          session_id: session.id,
          time_period: o.time_period,
          current_routine: o.current_routine.trim(),
          want_to_try: o.want_to_try.trim(),
          behavior_category: o.behavior_category,
          interest_level: o.interest_level || 'want_to_try',
        }));
      if (rows.length > 0) {
        const { error: oe } = await supabaseAdmin.from('lifestyle_opportunities').insert(rows);
        if (oe) return NextResponse.json({ success: false, error: 'บันทึกรายการโอกาสไม่สำเร็จ: ' + oe.message }, { status: 500 });
      }

      return NextResponse.json({ success: true, sessionId: session.id, opportunities: rows.length });
    }

    // ---------- action: review (เจ้าหน้าที่ทบทวน/ปรับ) ----------
    if (action === 'review') {
      if (!['admin', 'doctor'].includes(staff.role)) {
        return NextResponse.json({ success: false, error: 'เฉพาะเจ้าหน้าที่ (admin/doctor) เท่านั้นที่ทบทวนได้' }, { status: 403 });
      }
      const { sessionId, items } = body; // items: [{id, review_status, target_freq_per_week, target_unit, target_note}]
      if (!sessionId || !Array.isArray(items)) {
        return NextResponse.json({ success: false, error: 'ข้อมูลไม่ครบ' }, { status: 400 });
      }
      for (const it of items) {
        if (!it.id || !['keep', 'edit', 'reject'].includes(it.review_status)) continue;
        const { error: ue } = await supabaseAdmin
          .from('lifestyle_opportunities')
          .update({
            review_status: it.review_status,
            target_freq_per_week: it.target_freq_per_week ?? null,
            target_unit: it.target_unit ?? null,
            target_note: it.target_note ?? null,
          })
          .eq('id', it.id);
        if (ue) return NextResponse.json({ success: false, error: 'อัปเดตไม่สำเร็จ: ' + ue.message }, { status: 500 });
      }
      const { error: se } = await supabaseAdmin
        .from('lifestyle_sessions')
        .update({ status: 'reviewed', reviewed_by: userId, reviewed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq('id', sessionId);
      if (se) return NextResponse.json({ success: false, error: 'อัปเดตสถานะไม่สำเร็จ: ' + se.message }, { status: 500 });
      return NextResponse.json({ success: true });
    }

    // ---------- action: agree (ยืนยันข้อตกลง — จนท./อสม. กดแทนได้) ----------
    if (action === 'agree') {
      const { sessionId, items } = body; // items: [{id, agreed, agreed_note}]
      if (!sessionId || !Array.isArray(items)) {
        return NextResponse.json({ success: false, error: 'ข้อมูลไม่ครบ' }, { status: 400 });
      }
      for (const it of items) {
        if (!it.id || !['yes', 'no'].includes(it.agreed)) continue;
        const { error: ue } = await supabaseAdmin
          .from('lifestyle_opportunities')
          .update({ agreed: it.agreed, agreed_note: it.agreed_note ?? null })
          .eq('id', it.id);
        if (ue) return NextResponse.json({ success: false, error: 'อัปเดตไม่สำเร็จ: ' + ue.message }, { status: 500 });
      }
      const { error: se } = await supabaseAdmin
        .from('lifestyle_sessions')
        .update({
          status: 'agreed',
          agreed_by: userId,
          agreed_role: staff.role,
          agreed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', sessionId);
      if (se) return NextResponse.json({ success: false, error: 'อัปเดตสถานะไม่สำเร็จ: ' + se.message }, { status: 500 });
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ success: false, error: 'action ไม่รู้จัก' }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e?.message || 'เกิดข้อผิดพลาด' }, { status: 500 });
  }
}