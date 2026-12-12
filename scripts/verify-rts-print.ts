/**
 * scripts/verify-rts-print.ts
 *
 * Automated verification suite for Midterm Report (RTS) Print Settings.
 * SIMAK SMP ALKARIM RASYID
 *
 * Catatan Metodologi Pengujian:
 * - Bagian A: Pengujian Unit & Render Otomatis (Static Component DOM Evaluation via ReactDOMServer).
 * - Bagian B: Pengujian Identitas Wali Kelas per Rombel (Nama, Gelar, NIY dengan Awalan Nol).
 * - Bagian C: Evaluasi Isolasi Antar Rombel & Ketiadaan Label "Wali Kelas" di Bawah Nama.
 * - Bagian D: Evaluasi Batas Volumetrik Firestore 1 MiB.
 * - Keterbatasan: Pengujian ini menggunakan Mock Data dan TIDAK melakukan panggilan jaringan langsung
 *   ke Google Cloud Firestore live atau dialog pencetak fisik browser (window.print()).
 */

import React from "react";
import ReactDOMServer from "react-dom/server";
import { MidtermStudentReportPrintable } from "../src/components/MidtermStudentReportPrintable";
import {
  MidtermReportStudent,
  MidtermReportContext,
  MidtermPrintSettings
} from "../src/types/midtermReport.types";
import { ERaporSettingsConfig } from "../src/types/eRapor.types";
import { AppConfig } from "../src/config/appConfig";

// Base Mock Data
const mockStudent: MidtermReportStudent = {
  studentId: "std-001",
  studentName: "Ahmad Zaki",
  nis: "12345",
  nisn: "0098765432",
  scores: [
    {
      studentId: "std-001",
      subjectId: "sbj-mtk",
      subjectName: "Matematika",
      subjectType: "UMUM",
      score: 85,
      status: "TERISI"
    }
  ]
};

const mockContext7A: MidtermReportContext = {
  academicYearId: "ay-2024-2025",
  semesterId: "sem-1",
  classId: "cls-7a",
  className: "VII-A",
  gradeLevel: "VII",
  reportType: "TERPADU",
  homeroomTeacherId: "tch-wali-7a",
  homeroomTeacherName: "Ust. M. Ridwan, S.Pd.",
  homeroomTeacherNiy: "202107001",
  subjects: [
    {
      subjectId: "sbj-mtk",
      subjectName: "Matematika",
      subjectCode: "MTK",
      subjectType: "UMUM",
      group: "A",
      kkm: 75,
      hasUts: true
    }
  ],
  students: [mockStudent],
  generatedAt: new Date().toISOString()
};

const mockContext7B: MidtermReportContext = {
  academicYearId: "ay-2024-2025",
  semesterId: "sem-1",
  classId: "cls-7b",
  className: "VII-B",
  gradeLevel: "VII",
  reportType: "TERPADU",
  homeroomTeacherId: "tch-wali-7b",
  homeroomTeacherName: "Ustazah Siti Aminah, S.Pd.I.",
  homeroomTeacherNiy: undefined, // Tanpa NIY di data penugasan
  subjects: [
    {
      subjectId: "sbj-mtk",
      subjectName: "Matematika",
      subjectCode: "MTK",
      subjectType: "UMUM",
      group: "A",
      kkm: 75,
      hasUts: true
    }
  ],
  students: [{ ...mockStudent, studentId: "std-002", studentName: "Fatimah Azzahra" }],
  generatedAt: new Date().toISOString()
};

const mockContext8A: MidtermReportContext = {
  academicYearId: "ay-2024-2025",
  semesterId: "sem-1",
  classId: "cls-8a",
  className: "VIII-A",
  gradeLevel: "VIII",
  reportType: "TERPADU",
  homeroomTeacherId: "tch-wali-8a",
  homeroomTeacherName: "Ust. Hendra Wijaya, M.Pd.",
  homeroomTeacherNiy: "201908005",
  subjects: [
    {
      subjectId: "sbj-mtk",
      subjectName: "Matematika",
      subjectCode: "MTK",
      subjectType: "UMUM",
      group: "A",
      kkm: 75,
      hasUts: true
    }
  ],
  students: [{ ...mockStudent, studentId: "std-003", studentName: "Zaidan Al-Farisi" }],
  generatedAt: new Date().toISOString()
};

const mockIdentity: AppConfig = {
  foundationName: "Yayasan Alkarim Rasyid",
  schoolName: "SMP Alkarim Rasyid",
  schoolAbbreviation: "SMP AKR",
  logoUrl: "/logo.png",
  faviconUrl: "/favicon.ico",
  address: "Ds. Sukabanjar Kec. Gedong Tataan Kab. Pesawaran - Lampung 35366",
  village: "Sukabanjar",
  district: "Gedong Tataan",
  regency: "Pesawaran",
  province: "Lampung",
  postalCode: "35366",
  phone: "0822 8000 3961",
  whatsapp: "0822 8000 3961",
  email: "ponpesalkarimrasyidindonesia@gmail.com",
  website: "https://alkarimrasyid.sch.id",
  name: "SIMAK",
  shortName: "SIMAK",
  fullName: "Sistem Manajemen Akademik",
  tagline: "Sistem Manajemen Akademik Terintegrasi",
  version: "1.2.1",
  buildNumber: "103",
  buildDate: "2026-07-30",
  developer: "Admin",
  developerNote: "",
  releaseYear: "2026",
  techStack: [],
  themeColor: "#4f46e5",
  backgroundColor: "#0f172a",
  copyright: "© 2026",
  principalName: "H. Abdullah",
  principalDegree: "M.Pd.",
  principalNipNiy: "NIY. 202001001",
  principalSignatureUrl: ""
};

const mockERaporConfig: ERaporSettingsConfig = {
  tpWeight: 60,
  utsWeight: 20,
  sasWeight: 20,
  isOpen: true,
  headmasterName: "H. Abdullah, M.Pd.",
  headmasterSignatureUrl: ""
};

const SAMPLE_1PX_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

console.log("================================================================================");
console.log("SUITE AUDIT AKHIR PENGATURAN CETAK RAPOR TENGAH SEMESTER (RTS)");
console.log("SIMAK SMP ALKARIM RASYID — IDENTITAS WALI KELAS PER ROMBEL");
console.log("================================================================================");

let totalTests = 0;
let passedTests = 0;

function assertCondition(desc: string, condition: boolean) {
  totalTests++;
  if (condition) {
    console.log(`  [PASS] ${desc}`);
    passedTests++;
  } else {
    console.error(`  [FAIL] ${desc}`);
  }
}

// -----------------------------------------------------------------------------
// 1. PENGUJIAN SKENARIO CETAK & TATA LETAK RESMI (MOCK RENDERING)
// -----------------------------------------------------------------------------
console.log("\n1. PENGUJIAN RENDERING KOMPONEN CETAK & TATA LETAK DOKUMEN:");

// Skenario 1.1: Semua gambar kosong
{
  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(MidtermStudentReportPrintable, {
      student: mockStudent,
      context: mockContext7A,
      reportType: "TERPADU",
      printConfig: mockERaporConfig,
      midtermPrintConfig: {
        headmasterName: "H. Abdullah, M.Pd.",
        headmasterSignatureUrl: "",
        schoolStampUrl: "",
        homeroomTeachers: {}
      },
      identity: mockIdentity
    })
  );
  assertCondition("Semua gambar kosong: Tidak ada tag <img> untuk tanda tangan/cap", !html.includes('alt="Tanda Tangan') && !html.includes('alt="Cap Sekolah'));
  assertCondition("Semua gambar kosong: Nama wali kelas penugasan tetap tercetak", html.includes("Ust. M. Ridwan, S.Pd."));
  assertCondition("Semua gambar kosong: Nama kepala sekolah tetap tercetak", html.includes("H. Abdullah, M.Pd."));
  assertCondition("Semua gambar kosong: Ruang tanda tangan manual wali kelas tersedia (tidak ada tag img)", !html.includes('alt="Tanda Tangan Wali Kelas"'));
}

// Skenario 1.2: Hanya tanda tangan kepala sekolah
{
  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(MidtermStudentReportPrintable, {
      student: mockStudent,
      context: mockContext7A,
      reportType: "TERPADU",
      printConfig: mockERaporConfig,
      midtermPrintConfig: {
        headmasterName: "H. Abdullah, M.Pd.",
        headmasterSignatureUrl: SAMPLE_1PX_PNG,
        schoolStampUrl: "",
        homeroomTeachers: {}
      },
      identity: mockIdentity
    })
  );
  assertCondition("Hanya TTD Kepsek: TTD kepala sekolah tampil", html.includes('alt="Tanda Tangan Kepala Sekolah"'));
  assertCondition("Hanya TTD Kepsek: Cap sekolah tidak tampil", !html.includes('alt="Cap Sekolah"'));
  assertCondition("Hanya TTD Kepsek: Tanda tangan wali kelas manual (tanpa tag img)", !html.includes('alt="Tanda Tangan Wali Kelas"'));
}

// Skenario 1.3: Cap dan TTD Kepsek bersamaan (Posisi tumpang tindih wajar)
{
  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(MidtermStudentReportPrintable, {
      student: mockStudent,
      context: mockContext7A,
      reportType: "TERPADU",
      printConfig: mockERaporConfig,
      midtermPrintConfig: {
        headmasterName: "H. Abdullah, M.Pd.",
        headmasterSignatureUrl: SAMPLE_1PX_PNG,
        schoolStampUrl: SAMPLE_1PX_PNG,
        homeroomTeachers: {}
      },
      identity: mockIdentity
    })
  );
  assertCondition("Cap & TTD Kepsek: Keduanya ter-render bersamaan", html.includes('alt="Cap Sekolah"') && html.includes('alt="Tanda Tangan Kepala Sekolah"'));
  const stampIdx = html.indexOf('alt="Cap Sekolah"');
  const sigIdx = html.indexOf('alt="Tanda Tangan Kepala Sekolah"');
  const nameIdx = html.indexOf("H. Abdullah, M.Pd.");
  assertCondition("Cap & TTD Kepsek: Cap di-render sebelum TTD (layer latar / z-0)", stampIdx < sigIdx);
  assertCondition("Cap & TTD Kepsek: Nama penandatangan di-render setelah TTD & Cap (di bawahnya)", sigIdx < nameIdx && stampIdx < nameIdx);
}

// -----------------------------------------------------------------------------
// 2. PENGUJIAN IDENTITAS WALI KELAS PER ROMBEL & ISOLASI ANTAR ROMBEL
// -----------------------------------------------------------------------------
console.log("\n2. PENGUJIAN IDENTITAS WALI KELAS PER ROMBEL & ISOLASI ANTAR ROMBEL:");
{
  // Konfigurasi RTS dengan pengaturan identitas khusus Kelas 7A dan Kelas 8A, sedangkan Kelas 7B default
  const perRombelConfig: MidtermPrintSettings = {
    headmasterName: "H. Abdullah, M.Pd.",
    headmasterSignatureUrl: SAMPLE_1PX_PNG,
    schoolStampUrl: SAMPLE_1PX_PNG,
    homeroomTeachers: {
      "cls-7a": {
        name: "Ust. Muhammad Ridwan, S.Pd.I., Gr.",
        niy: "0123456789" // format angka nol di depan
      },
      "cls-8a": {
        name: "Ust. Hendra Wijaya, M.Pd., Kons.",
        niy: "0987654321"
      }
    }
  };

  // Render Kelas 7A
  const html7A = ReactDOMServer.renderToStaticMarkup(
    React.createElement(MidtermStudentReportPrintable, {
      student: mockStudent,
      context: mockContext7A,
      reportType: "TERPADU",
      printConfig: mockERaporConfig,
      midtermPrintConfig: perRombelConfig,
      identity: mockIdentity
    })
  );

  // Render Kelas 7B (tanpa pengaturan khusus di homeroomTeachers, penugasan tanpa NIY)
  const html7B = ReactDOMServer.renderToStaticMarkup(
    React.createElement(MidtermStudentReportPrintable, {
      student: mockContext7B.students[0],
      context: mockContext7B,
      reportType: "TERPADU",
      printConfig: mockERaporConfig,
      midtermPrintConfig: perRombelConfig,
      identity: mockIdentity
    })
  );

  // Render Kelas 8A
  const html8A = ReactDOMServer.renderToStaticMarkup(
    React.createElement(MidtermStudentReportPrintable, {
      student: mockContext8A.students[0],
      context: mockContext8A,
      reportType: "TERPADU",
      printConfig: mockERaporConfig,
      midtermPrintConfig: perRombelConfig,
      identity: mockIdentity
    })
  );

  // Uji Kelas 7A
  assertCondition("Kelas 7A: Nama lengkap beserta gelar kustom tercetak", html7A.includes("Ust. Muhammad Ridwan, S.Pd.I., Gr."));
  assertCondition("Kelas 7A: NIY dengan awalan angka nol (0123456789) tercetak utuh", html7A.includes("NIY. 0123456789"));
  assertCondition("Kelas 7A: Label 'Wali Kelas' di bawah nama telah dihapus sepenuhnya", !html7A.includes(">Wali Kelas</p>"));

  // Uji Isolasi: Kelas 7A tidak merubah Kelas 7B
  assertCondition("Kelas 7B: TIDAK terpengaruh oleh nama wali kelas 7A", !html7B.includes("Ust. Muhammad Ridwan"));
  assertCondition("Kelas 7B: Menggunakan nama wali kelas penugasan asli (Ustazah Siti Aminah)", html7B.includes("Ustazah Siti Aminah, S.Pd.I."));
  
  // Periksa area di bawah nama wali kelas 7B (bukan kolom kepala sekolah yang memiliki NIY. 202001001)
  const wali7BIdx = html7B.indexOf("Ustazah Siti Aminah, S.Pd.I.");
  const blockUnderWali7B = html7B.substring(wali7BIdx, wali7BIdx + 160);
  assertCondition("Kelas 7B: Tanpa NIY tidak memunculkan nomor rekaan di bawah nama wali kelas", !blockUnderWali7B.includes("NIY") && !blockUnderWali7B.includes("0123456789"));
  assertCondition("Kelas 7B: Tanpa NIY tidak memunculkan label 'Wali Kelas' di bawah nama", !blockUnderWali7B.includes("Wali Kelas"));

  // Uji Isolasi: Kelas 8A memiliki identitas sendiri
  assertCondition("Kelas 8A: Menampilkan identitas wali kelas 8A sendiri", html8A.includes("Ust. Hendra Wijaya, M.Pd., Kons.") && html8A.includes("NIY. 0987654321"));
  assertCondition("Kelas 8A: Tidak tertukar dengan wali kelas 7A", !html8A.includes("Ust. Muhammad Ridwan"));
}

// -----------------------------------------------------------------------------
// 3. PENGUJIAN PERSISTENSI & KOMPATIBILITAS GLOBAL SETTINGS
// -----------------------------------------------------------------------------
console.log("\n3. PENGUJIAN PERSISTENSI & KOMPATIBILITAS GLOBAL SETTINGS:");
{
  const globalAndPerRombelConfig: MidtermPrintSettings = {
    reportCity: "Solok",
    reportDate: "18 Oktober 2026",
    schoolLogoUrl: "data:image/png;base64,LOGO_SEKOLAH_MOCK",
    pesantrenLogoUrl: "data:image/png;base64,LOGO_PESANTREN_MOCK",
    accreditationText: "Terakreditasi A (BAN-S/M)",
    headmasterName: "H. Abdullah, M.Pd.",
    headmasterTitle: "Kepala Sekolah / Kepala Madrasah",
    headmasterNipNiy: "NIY. 202001001",
    headmasterSignatureUrl: SAMPLE_1PX_PNG,
    schoolStampUrl: SAMPLE_1PX_PNG,
    homeroomTeachers: {
      "cls-7a": {
        name: "Ust. M. Ridwan, M.Pd.",
        niy: "0199228833"
      }
    }
  };

  const html = ReactDOMServer.renderToStaticMarkup(
    React.createElement(MidtermStudentReportPrintable, {
      student: mockStudent,
      context: mockContext7A,
      reportType: "TERPADU",
      printConfig: mockERaporConfig,
      midtermPrintConfig: globalAndPerRombelConfig,
      identity: mockIdentity
    })
  );

  assertCondition("Global Settings: KOP Logo Pesantren & Sekolah tetap berlaku", html.includes('alt="Logo Pondok Pesantren"') && html.includes('alt="Logo Sekolah"'));
  assertCondition("Global Settings: Keterangan akreditasi tetap tercetak", html.includes("Terakreditasi A (BAN-S/M)"));
  assertCondition("Global Settings: Kota dan Tanggal pengesahan tetap tercetak persisten", html.includes("Solok, 18 Oktober 2026"));
  assertCondition("Global Settings: Identitas dan Cap Kepala Sekolah tidak terpengaruh", html.includes("H. Abdullah, M.Pd.") && html.includes("NIY. 202001001") && html.includes('alt="Cap Sekolah"'));
  assertCondition("Per Rombel: Wali Kelas 7A tercetak sesuai konfigurasi kustom", html.includes("Ust. M. Ridwan, M.Pd.") && html.includes("NIY. 0199228833"));
  assertCondition("Kesejajaran: Kolom Wali Kelas dan Kepala Sekolah tetap sejajar vertikal", html.includes("Wali Kelas VII-A") && html.includes("Kepala Sekolah / Kepala Madrasah"));
}

// -----------------------------------------------------------------------------
// 4. ANALISIS VOLUMETRIK PAYLOAD FIRESTORE (1 MiB LIMIT)
// -----------------------------------------------------------------------------
console.log("\n4. ANALISIS VOLUMETRIK PAYLOAD FIRESTORE (1 MiB LIMIT):");
{
  const FIRESTORE_MAX_BYTES = 1048576; // 1 MiB
  const mockPayloadWithHomeroom: MidtermPrintSettings = {
    reportCity: "Solok",
    reportDate: "18 Oktober 2026",
    schoolLogoUrl: "data:image/png;base64," + "A".repeat(38 * 1024),
    pesantrenLogoUrl: "data:image/png;base64," + "B".repeat(38 * 1024),
    accreditationText: "Terakreditasi A",
    headmasterName: "H. Abdullah, M.Pd.",
    headmasterTitle: "Kepala Sekolah / Kepala Madrasah",
    headmasterNipNiy: "NIY. 202001001",
    headmasterSignatureUrl: "data:image/png;base64," + "C".repeat(24 * 1024),
    schoolStampUrl: "data:image/png;base64," + "D".repeat(38 * 1024),
    homeroomTeachers: {
      "cls-7a": { name: "Ust. Ridwan, S.Pd.I.", niy: "0123456789" },
      "cls-7b": { name: "Ustazah Siti, S.Pd.", niy: "0987654321" },
      "cls-8a": { name: "Ust. Hendra, M.Pd.", niy: "0234567890" },
      "cls-8b": { name: "Ust. Ahmad, S.Si.", niy: "0345678901" },
      "cls-9a": { name: "Ust. Fajar, S.Pd.", niy: "0456789012" },
      "cls-9b": { name: "Ustazah Nur, M.Pd.", niy: "0567890123" }
    }
  };

  const jsonString = JSON.stringify(mockPayloadWithHomeroom);
  const totalBytes = Buffer.byteLength(jsonString, "utf8");
  console.log(`  - Total ukuran payload dengan identitas per rombel: ${(totalBytes / 1024).toFixed(1)} KB`);
  assertCondition("Ukuran dokumen jauh di bawah batas 1 MiB (< 20% kuota):", totalBytes < (FIRESTORE_MAX_BYTES * 0.2));
}

console.log("\n================================================================================");
console.log(`HASIL AKHIR AUDIT: ${passedTests} / ${totalTests} PENGUJIAN BERHASIL.`);
console.log("================================================================================");
