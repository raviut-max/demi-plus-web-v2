// app/admin/geography-backup/page.tsx
// ✅ หน้า Backup ข้อมูลภูมิศาสตร์ (Provinces + Subdistricts) → Export Excel
// ✅ ใช้ library: xlsx (SheetJS)
'use client';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase/client';
import { checkSession, logout, getUserHospitalInfo } from '@/lib/supabase/queries';
import * as XLSX from 'xlsx';
import {
  Download, ArrowLeft, MapPin, Loader2, LogOut, FileSpreadsheet,
  CheckCircle, AlertCircle, RefreshCw, Database
} from 'lucide-react';

interface Province {
  id: string;
  name: string;
  code?: string;
  [key: string]: any;
}

interface Subdistrict {
  id: string;
  name: string;
  district_id?: string;
  district_name?: string;
  province_id?: string;
  province_name?: string;
  postal_code?: string;
  [key: string]: any;
}

export default function GeographyBackupPage() {
  const router = useRouter();
  const [user, setUser] = useState<any>(null);
  const [userHospital, setUserHospital] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [provinces, setProvinces] = useState<Province[]>([]);
  const [subdistricts, setSubdistricts] = useState<Subdistrict[]>([]);
  const [provincesCount, setProvincesCount] = useState(0);
  const [subdistrictsCount, setSubdistrictsCount] = useState(0);
  const [previewOpen, setPreviewOpen] = useState(false);

  // =====================================================
  // 📥 AUTH
  // =====================================================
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
        const [uH] = await Promise.all([getUserHospitalInfo(userData.id)]);
        setUserHospital(uH);
        await loadCounts();
      } catch (e: any) {
        setError(e?.message || 'เกิดข้อผิดพลาด');
      } finally {
        setLoading(false);
      }
    })();
  }, [router]);

  // =====================================================
  // 📊 โหลดจำนวนแถว (เร็ว — ใช้ count)
  // =====================================================
  const loadCounts = async () => {
    const [pRes, sRes] = await Promise.all([
      supabase.from('provinces').select('*', { count: 'exact', head: true }),
      supabase.from('subdistricts').select('*', { count: 'exact', head: true }),
    ]);
    setProvincesCount(pRes.count || 0);
    setSubdistrictsCount(sRes.count || 0);
  };

  // =====================================================
  // 📥 โหลดข้อมูลจริง (สำหรับ export)
  // =====================================================
  const loadAllData = async () => {
    setExporting(true);
    setError('');
    setSuccess('');
    try {
      const [pRes, sRes] = await Promise.all([
        supabase.from('provinces').select('*').order('name'),
        supabase.from('subdistricts').select('*').order('name'),
      ]);
      if (pRes.error) throw pRes.error;
      if (sRes.error) throw sRes.error;
      setProvinces(pRes.data || []);
      setSubdistricts(sRes.data || []);
      return { provinces: pRes.data || [], subdistricts: sRes.data || [] };
    } catch (e: any) {
      setError(e?.message || 'เกิดข้อผิดพลาดในการโหลดข้อมูล');
      return null;
    } finally {
      setExporting(false);
    }
  };

  // =====================================================
  // 📤 Export Functions
  // =====================================================

  // Helper: สร้าง Excel workbook
  const createWorkbook = (sheets: { name: string; data: any[][] }[]) => {
    const wb = XLSX.utils.book_new();
    sheets.forEach((sheet) => {
      const ws = XLSX.utils.aoa_to_sheet(sheet.data);
      // ปรับความกว้างคอลัมน์อัตโนมัติ
      const colWidths = sheet.data[0]?.map((_, i) => ({
        wch: Math.max(
          10,
          ...sheet.data.map((row) => String(row[i] || '').length)
        ),
      })) || [];
      ws['!cols'] = colWidths;
      XLSX.utils.book_append_sheet(wb, ws, sheet.name);
    });
    return wb;
  };

  // Helper: ดาวน์โหลดไฟล์
  const downloadWorkbook = (wb: XLSX.WorkBook, filename: string) => {
    XLSX.writeFile(wb, filename);
    setSuccess(`✅ Export สำเร็จ: ${filename}`);
    setTimeout(() => setSuccess(''), 3000);
  };

  // Export Provinces
  const exportProvinces = async () => {
    const data = await loadAllData();
    if (!data) return;

    const header = ['ID', 'ชื่อจังหวัด', 'รหัส', 'ข้อมูลเพิ่มเติม'];
    const rows = data.provinces.map((p) => [
      p.id,
      p.name,
      p.code || '',
      Object.keys(p).filter((k) => !['id', 'name', 'code'].includes(k)).join(', ') || '-',
    ]);

    const wb = createWorkbook([{ name: 'Provinces', data: [header, ...rows] }]);
    downloadWorkbook(wb, `provinces_backup_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  // Export Subdistricts
  const exportSubdistricts = async () => {
    const data = await loadAllData();
    if (!data) return;

    const header = ['ID', 'ชื่อตำบล', 'รหัสอำเภอ', 'รหัสจังหวัด', 'รหัสไปรษณีย์', 'ข้อมูลเพิ่มเติม'];
    const rows = data.subdistricts.map((s) => [
      s.id,
      s.name,
      s.district_id || '',
      s.province_id || '',
      s.postal_code || '',
      Object.keys(s)
        .filter((k) => !['id', 'name', 'district_id', 'province_id', 'postal_code'].includes(k))
        .join(', ') || '-',
    ]);

    const wb = createWorkbook([{ name: 'Subdistricts', data: [header, ...rows] }]);
    downloadWorkbook(wb, `subdistricts_backup_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  // Export All (หลาย sheets)
  const exportAll = async () => {
    const data = await loadAllData();
    if (!data) return;

    const dateStr = new Date().toISOString().split('T')[0];

    // Sheet 1: Provinces
    const pHeader = ['ID', 'ชื่อจังหวัด', 'รหัส'];
    const pRows = data.provinces.map((p) => [p.id, p.name, p.code || '']);

    // Sheet 2: Subdistricts
    const sHeader = ['ID', 'ชื่อตำบล', 'รหัสอำเภอ', 'รหัสจังหวัด', 'รหัสไปรษณีย์'];
    const sRows = data.subdistricts.map((s) => [
      s.id, s.name, s.district_id || '', s.province_id || '', s.postal_code || '',
    ]);

    // Sheet 3: Summary
    const summaryHeader = ['รายการ', 'จำนวน', 'วันที่ Export'];
    const summaryRows = [
      ['Provinces', data.provinces.length, dateStr],
      ['Subdistricts', data.subdistricts.length, dateStr],
      ['รวม', data.provinces.length + data.subdistricts.length, dateStr],
    ];

    const wb = createWorkbook([
      { name: 'Provinces', data: [pHeader, ...pRows] },
      { name: 'Subdistricts', data: [sHeader, ...sRows] },
      { name: 'Summary', data: [summaryHeader, ...summaryRows] },
    ]);

    downloadWorkbook(wb, `geography_backup_${dateStr}.xlsx`);
  };

  // =====================================================
  // 🎨 RENDER
  // =====================================================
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
      {/* Header */}
      <div className="bg-white shadow-sm border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 py-6">
          <button
            onClick={() => router.push('/admin/dashboard')}
            className="flex items-center gap-2 text-gray-600 hover:text-gray-800 mb-4"
          >
            <ArrowLeft className="w-4 h-4" /> กลับ Dashboard
          </button>
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div>
              <h1 className="text-3xl font-bold text-gray-800 flex items-center gap-3">
                <span className="bg-blue-100 text-blue-600 p-2 rounded-lg">
                  <MapPin className="w-6 h-6" />
                </span>
                Backup ข้อมูลภูมิศาสตร์
              </h1>
              <p className="text-gray-600 mt-1">Export ข้อมูลจังหวัดและตำบลเป็นไฟล์ Excel</p>
            </div>
            <div className="flex items-center gap-4 flex-wrap">
              {userHospital && (
                <div className="text-right bg-blue-50 px-4 py-3 rounded-xl border border-blue-200">
                  <p className="font-semibold text-gray-800">{user?.full_name_th}</p>
                  <p className="text-xs text-gray-500">{userHospital.name}</p>
                </div>
              )}
              <button
                onClick={() => { logout(); router.push('/admin/login'); }}
                className="px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600"
              >
                <LogOut className="w-4 h-4 inline mr-2" /> ออกจากระบบ
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-8 space-y-6">
        {/* Messages */}
        {error && (
          <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-red-600 mt-0.5" />
            <p className="text-red-700">{error}</p>
          </div>
        )}
        {success && (
          <div className="bg-green-50 border border-green-200 rounded-xl p-4 flex items-start gap-3">
            <CheckCircle className="w-5 h-5 text-green-600 mt-0.5" />
            <p className="text-green-700">{success}</p>
          </div>
        )}

        {/* Stats Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white rounded-xl shadow-sm border p-6 flex items-center gap-4">
            <div className="w-12 h-12 bg-blue-100 rounded-full flex items-center justify-center">
              <Database className="w-6 h-6 text-blue-600" />
            </div>
            <div>
              <p className="text-sm text-gray-500">จังหวัด (Provinces)</p>
              <p className="text-2xl font-bold text-gray-800">{provincesCount.toLocaleString()}</p>
            </div>
          </div>
          <div className="bg-white rounded-xl shadow-sm border p-6 flex items-center gap-4">
            <div className="w-12 h-12 bg-green-100 rounded-full flex items-center justify-center">
              <MapPin className="w-6 h-6 text-green-600" />
            </div>
            <div>
              <p className="text-sm text-gray-500">ตำบล (Subdistricts)</p>
              <p className="text-2xl font-bold text-gray-800">{subdistrictsCount.toLocaleString()}</p>
            </div>
          </div>
          <div className="bg-white rounded-xl shadow-sm border p-6 flex items-center gap-4">
            <div className="w-12 h-12 bg-purple-100 rounded-full flex items-center justify-center">
              <FileSpreadsheet className="w-6 h-6 text-purple-600" />
            </div>
            <div>
              <p className="text-sm text-gray-500">รวมทั้งหมด</p>
              <p className="text-2xl font-bold text-gray-800">
                {(provincesCount + subdistrictsCount).toLocaleString()}
              </p>
            </div>
          </div>
        </div>

        {/* Export Buttons */}
        <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-200">
          <h2 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
            <Download className="w-5 h-5 text-blue-600" />
            Export เป็นไฟล์ Excel
          </h2>
          <p className="text-sm text-gray-600 mb-6">
            เลือกประเภทข้อมูลที่ต้องการ Export ระบบจะดาวน์โหลดไฟล์ .xlsx ให้ทันที
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <button
              onClick={exportProvinces}
              disabled={exporting || provincesCount === 0}
              className="flex flex-col items-center gap-3 p-6 bg-gradient-to-br from-blue-50 to-blue-100 border-2 border-blue-200 rounded-xl hover:from-blue-100 hover:to-blue-200 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <FileSpreadsheet className="w-10 h-10 text-blue-600" />
              <div className="text-center">
                <p className="font-bold text-gray-800">Export Provinces</p>
                <p className="text-xs text-gray-500 mt-1">
                  {provincesCount.toLocaleString()} จังหวัด
                </p>
              </div>
            </button>

            <button
              onClick={exportSubdistricts}
              disabled={exporting || subdistrictsCount === 0}
              className="flex flex-col items-center gap-3 p-6 bg-gradient-to-br from-green-50 to-green-100 border-2 border-green-200 rounded-xl hover:from-green-100 hover:to-green-200 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <FileSpreadsheet className="w-10 h-10 text-green-600" />
              <div className="text-center">
                <p className="font-bold text-gray-800">Export Subdistricts</p>
                <p className="text-xs text-gray-500 mt-1">
                  {subdistrictsCount.toLocaleString()} ตำบล
                </p>
              </div>
            </button>

            <button
              onClick={exportAll}
              disabled={exporting}
              className="flex flex-col items-center gap-3 p-6 bg-gradient-to-br from-purple-50 to-purple-100 border-2 border-purple-200 rounded-xl hover:from-purple-100 hover:to-purple-200 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {exporting ? (
                <Loader2 className="w-10 h-10 text-purple-600 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-10 h-10 text-purple-600" />
              )}
              <div className="text-center">
                <p className="font-bold text-gray-800">Export All (3 Sheets)</p>
                <p className="text-xs text-gray-500 mt-1">
                  Provinces + Subdistricts + Summary
                </p>
              </div>
            </button>
          </div>
        </div>

        {/* Info Box */}
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-6">
          <h3 className="font-bold text-amber-800 mb-3 flex items-center gap-2">
            <AlertCircle className="w-5 h-5" />
            ข้อมูลที่ Export
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
            <div>
              <p className="font-semibold text-amber-900 mb-2">📍 Sheet: Provinces</p>
              <ul className="list-disc list-inside text-amber-800 space-y-1">
                <li>ID (UUID)</li>
                <li>ชื่อจังหวัด (name)</li>
                <li>รหัสจังหวัด (code)</li>
              </ul>
            </div>
            <div>
              <p className="font-semibold text-amber-900 mb-2">📍 Sheet: Subdistricts</p>
              <ul className="list-disc list-inside text-amber-800 space-y-1">
                <li>ID (UUID)</li>
                <li>ชื่อตำบล (name)</li>
                <li>รหัสอำเภอ (district_id)</li>
                <li>รหัสจังหวัด (province_id)</li>
                <li>รหัสไปรษณีย์ (postal_code)</li>
              </ul>
            </div>
          </div>
        </div>

        {/* Preview Toggle */}
        <div className="bg-white rounded-xl shadow-lg p-6 border border-gray-200">
          <button
            onClick={() => setPreviewOpen(!previewOpen)}
            className="flex items-center gap-2 text-gray-700 hover:text-gray-900 font-semibold"
          >
            <RefreshCw className="w-4 h-4" />
            {previewOpen ? 'ซ่อน' : 'แสดง'} ตัวอย่างข้อมูล (Preview)
          </button>
          {previewOpen && (
            <div className="mt-4 space-y-4">
              <div>
                <h4 className="font-semibold text-gray-700 mb-2">ตัวอย่าง Provinces (5 แถวแรก)</h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm border">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-3 py-2 border text-left">ID</th>
                        <th className="px-3 py-2 border text-left">ชื่อ</th>
                        <th className="px-3 py-2 border text-left">รหัส</th>
                      </tr>
                    </thead>
                    <tbody>
                      {provinces.slice(0, 5).map((p) => (
                        <tr key={p.id} className="hover:bg-gray-50">
                          <td className="px-3 py-2 border font-mono text-xs">{p.id?.slice(0, 8)}...</td>
                          <td className="px-3 py-2 border">{p.name}</td>
                          <td className="px-3 py-2 border">{p.code || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div>
                <h4 className="font-semibold text-gray-700 mb-2">ตัวอย่าง Subdistricts (5 แถวแรก)</h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm border">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className="px-3 py-2 border text-left">ID</th>
                        <th className="px-3 py-2 border text-left">ชื่อ</th>
                        <th className="px-3 py-2 border text-left">Province ID</th>
                        <th className="px-3 py-2 border text-left">Postal Code</th>
                      </tr>
                    </thead>
                    <tbody>
                      {subdistricts.slice(0, 5).map((s) => (
                        <tr key={s.id} className="hover:bg-gray-50">
                          <td className="px-3 py-2 border font-mono text-xs">{s.id?.slice(0, 8)}...</td>
                          <td className="px-3 py-2 border">{s.name}</td>
                          <td className="px-3 py-2 border font-mono text-xs">{s.province_id?.slice(0, 8) || '-'}</td>
                          <td className="px-3 py-2 border">{s.postal_code || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}