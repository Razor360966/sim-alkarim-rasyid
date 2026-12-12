import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ERaporPrintable } from "../src/components/ERaporPrintable";
import { AppConfig } from "../src/config/appConfig";
import { Student } from "../src/types";
import { ERaporSettingsConfig } from "../src/types/eRapor.types";

let passed = 0;
let failed = 0;

function assert(condition: boolean, msg: string) {
  if (condition) {
    console.log(`  PASS: ${msg}`);
    passed++;
  } else {
    console.error(`  FAIL: ${msg}`);
    failed++;
  }
}

const mockStudent: Student = {
  id: "doc-student-uid-999",
  nis: "STD-KODE-2026-01",
  nisn: "0091234567",
  name: "Ahmad Fauzan Ramadhan",
  className: "VII-A",
  classId: "cls_7a",
  gender: "L",
  status: "Aktif"
} as Student;

const mockStudentNoNisn: Student = {
  id: "doc-student-uid-888",
  nis: "STD-KODE-2026-02",
  nisn: "",
  name: "Bilal Al Fatih",
  className: "Kelas VIII-B",
  classId: "cls_8b",
  gender: "L",
  status: "Aktif"
} as Student;

const mockIdentity: AppConfig = {
  foundationName: "Yayasan Alkarim Rasyid",
  schoolName: "SMP Alkarim Rasyid",
  schoolAbbreviation: "SMP AKR",
  logoUrl: "/logo.png",
  faviconUrl: "/favicon.ico",
  address: "Jl. Sekolah Pendidikan No. 10, Lampung",
  village: "Sukabanjar",
  district: "Gedong Tataan",
  regency: "Pesawaran",
  province: "Lampung",
  postalCode: "35366",
  phone: "082200001111",
  whatsapp: "082200001111",
  email: "info@alkarimrasyid.sch.id",
  website: "https://alkarimrasyid.sch.id",
  name: "SIMAK",
  shortName: "SIMAK",
  fullName: "Sistem Manajemen Akademik",
  tagline: "SIMAK",
  version: "1.2.1",
  buildNumber: "103",
  buildDate: "2026-07-30",
  developer: "Dev",
  developerNote: "Dev",
  releaseYear: "2026",
  techStack: ["React"],
  themeColor: "#4f46e5",
  backgroundColor: "#0f172a",
  principalName: "Ustadz Kepala Sekolah, M.Pd.",
  principalDegree: "M.Pd.",
  principalNipNiy: "NIY. 198501012010",
  principalSignatureUrl: "https://example.com/ttd-kepsek.png",
  pimpinanPondokName: "K.H. Pimpinan Pondok, Lc., M.A.",
  pimpinanPondokTitle: "Pimpinan Pondok",
  pimpinanPondokNipNiy: "NIY. 197801012005",
  pimpinanPondokSignatureUrl: "https://example.com/ttd-pimpinan.png",
  copyright: "© 2026"
};

const mockPrintConfig: ERaporSettingsConfig = {
  tpWeight: 60,
  utsWeight: 20,
  sasWeight: 20,
  isOpen: true,
  generalReport: { paperSize: "A4", orientation: "portrait" },
  pesantrenReport: { paperSize: "F4", orientation: "portrait" },
  headmasterName: "Ustadz Kepala Sekolah, M.Pd.",
  headmasterSignatureUrl: "https://example.com/ttd-kepsek.png",
  pimpinanPondokName: "K.H. Pimpinan Pondok, Lc., M.A.",
  pimpinanPondokTitle: "Pimpinan Pondok",
  pimpinanPondokNipNiy: "NIY. 197801012005",
  pimpinanPondokSignatureUrl: "https://example.com/ttd-pimpinan.png",
  generalReportHeader: {
    institutionName: "SMP ALKARIM RASYID LAMPUNG",
    subTitle: "Sekolah Menengah Pertama",
    address: "Jl. Raya Pendidikan No. 77, Gedong Tataan, Pesawaran",
    phone: "0811111",
    email: "smp@alkarimrasyid.sch.id",
    website: "www.alkarimrasyid.sch.id"
  },
  pesantrenReportHeader: {
    institutionName: "PONDOK PESANTREN QUR'AN DAN DAKWAH ALKARIM RASYID",
    subTitle: "Kepesantrenan",
    address: "Komplek Asrama Pondok Alkarim Rasyid, Sukabanjar, Pesawaran",
    phone: "0822222",
    email: "pondok@alkarimrasyid.sch.id",
    website: "www.alkarimrasyid.sch.id"
  }
};

const commonProps = {
  student: mockStudent,
  className: "VII-A",
  gradeLevel: "7",
  homeroomTeacherName: "Mahfudziah, S.Pd.",
  identity: mockIdentity,
  academicYear: "2026/2027",
  semester: "Ganjil",
  generalSubjects: [
    { subjectName: "Matematika", group: "A", finalScore: 88, description: "Baik dalam aljabar." }
  ],
  pondokSubjects: [
    { subjectName: "Tahfidz Al-Qur'an", finalScore: 92, ketercapaian: "Sangat baik dan lancar." }
  ],
  extracurriculars: [
    { id: "ek-1", extracurricularName: "Panahan", participationStatus: "AKTIF", progress: "Sangat baik", validationStatus: "TERVALIDASI" }
  ],
  homeroomNote: {
    academicYearId: "ay-1",
    semesterId: "sem-1",
    classId: "cls_7a",
    studentId: mockStudent.id,
    studentName: mockStudent.name,
    note: "Terus pertahankan prestasinya."
  },
  musrifDevelopment: {
    academicYearId: "ay-1",
    semesterId: "sem-1",
    classId: "cls_7a",
    studentId: mockStudent.id,
    studentName: mockStudent.name,
    quranProgress: { tahfidzAchievement: "Juz 30", tilawahLevel: "Tartil", description: "Lancar." },
    dailyWorship: { description: "Tertib berjamaah." },
    characterAndAttitude: { description: "Sopan dan disiplin." },
    completenessStatus: "LENGKAP" as const,
    filledAspectCount: 3
  },
  verification: null,
  printDate: "19 Desember 2026",
  printConfig: mockPrintConfig
};

console.log("\n=================================================================");
console.log("TEST: REVISI FORMAT CETAK RAPOR SEKOLAH & RAPOR PONDOK");
console.log("=================================================================\n");

// 1. Render Rapor Sekolah (UMUM)
const htmlSekolah = renderToStaticMarkup(
  React.createElement(ERaporPrintable, { ...commonProps, forcedReportType: "UMUM" })
);

console.log("1. Rapor Sekolah (UMUM):");
assert(!htmlSekolah.includes("LAPORAN HASIL BELAJAR PESERTA DIDIK"), "Kop/judul besar Rapor Sekolah dihapus");
assert(!htmlSekolah.includes("IDENTITAS PESERTA DIDIK"), "Banner judul IDENTITAS PESERTA DIDIK dihapus");
assert(!htmlSekolah.includes("border-double"), "Garis dekoratif kop surat dihapus");
assert(!htmlSekolah.includes("NIS / NISN"), "Label lama NIS / NISN tidak ada");
assert(!htmlSekolah.includes("Kode Santri"), "Label Kode Santri tidak ada");
assert(!htmlSekolah.includes(">Fase<"), "Field Fase tidak ada");
assert(!htmlSekolah.includes("STD-KODE-2026-01"), "NIS/Kode Santri tidak ditampilkan pada nilai NISN");
assert(!htmlSekolah.includes("doc-student-uid-999"), "Document ID/UID siswa tidak bocor");
assert(
  htmlSekolah.includes("Nama Peserta Didik") &&
    htmlSekolah.includes("NISN") &&
    htmlSekolah.includes("0091234567") &&
    htmlSekolah.includes("Nama Lembaga") &&
    htmlSekolah.includes("SMP ALKARIM RASYID LAMPUNG") &&
    htmlSekolah.includes("Alamat") &&
    htmlSekolah.includes("Jl. Raya Pendidikan No. 77, Gedong Tataan, Pesawaran") &&
    htmlSekolah.includes("Kelas") &&
    htmlSekolah.includes("VII-A") &&
    htmlSekolah.includes("Semester") &&
    htmlSekolah.includes("Ganjil") &&
    htmlSekolah.includes("Tahun Pelajaran") &&
    htmlSekolah.includes("2026/2027"),
  "Identitas 2 kolom Rapor Sekolah lengkap memakai nama & alamat sekolah"
);
assert(!htmlSekolah.includes("PONDOK PESANTREN QUR&#x27;AN"), "Rapor Sekolah tidak memakai nama pondok");
assert(
  htmlSekolah.includes("Matematika") &&
    htmlSekolah.includes("88") &&
    htmlSekolah.includes("Panahan") &&
    htmlSekolah.includes("Terus pertahankan prestasinya."),
  "Isi nilai mapel umum, ekstrakurikuler, dan catatan wali kelas tetap utuh"
);
assert(
  htmlSekolah.includes("Orang Tua / Wali Santri") &&
    htmlSekolah.includes("Wali Kelas VII-A") &&
    htmlSekolah.includes("Mahfudziah, S.Pd.") &&
    htmlSekolah.includes("Kepala Sekolah") &&
    htmlSekolah.includes("Ustadz Kepala Sekolah, M.Pd."),
  "Blok tanda tangan Rapor Sekolah (Orang Tua / Wali Santri, Wali Kelas, Kepala Sekolah) tidak berubah"
);

// 2. Render Rapor Pondok (PONDOK)
const htmlPondok = renderToStaticMarkup(
  React.createElement(ERaporPrintable, { ...commonProps, forcedReportType: "PONDOK" })
);

console.log("\n2. Rapor Pondok (PONDOK):");
assert(!htmlPondok.includes("LAPORAN HASIL BELAJAR KEPESANTRENAN"), "Kop/judul besar Rapor Pondok dihapus");
assert(!htmlPondok.includes("IDENTITAS PESERTA DIDIK"), "Banner judul IDENTITAS PESERTA DIDIK dihapus");
assert(!htmlPondok.includes("border-double"), "Garis dekoratif kop surat dihapus");
assert(!htmlPondok.includes("NIS / NISN"), "Label lama NIS / NISN tidak ada");
assert(!htmlPondok.includes("Kode Santri"), "Label Kode Santri tidak ada");
assert(!htmlPondok.includes(">Fase<"), "Field Fase tidak ada");
assert(
  htmlPondok.includes("Nama Peserta Didik") &&
    htmlPondok.includes("NISN") &&
    htmlPondok.includes("0091234567") &&
    htmlPondok.includes("Nama Lembaga") &&
    htmlPondok.includes("PONDOK PESANTREN QUR&#x27;AN DAN DAKWAH ALKARIM RASYID") &&
    htmlPondok.includes("Alamat") &&
    htmlPondok.includes("Komplek Asrama Pondok Alkarim Rasyid, Sukabanjar, Pesawaran"),
  "Rapor Pondok memakai Nama Lembaga Pondok dan Alamat Pondok"
);
assert(
  !htmlPondok.includes("SMP ALKARIM RASYID LAMPUNG") &&
    !htmlPondok.includes("Jl. Raya Pendidikan No. 77"),
  "Rapor Pondok tidak salah memakai nama atau alamat sekolah"
);
assert(
  !htmlPondok.includes("Wali Kelas") && !htmlPondok.includes("Mahfudziah, S.Pd."),
  "Tanda tangan Wali Kelas dihapus sepenuhnya dari Rapor Pondok"
);
assert(!htmlPondok.includes(">Kepala Sekolah<"), "Label Kepala Sekolah tidak muncul di tanda tangan Rapor Pondok");
assert(
  htmlPondok.includes("grid-cols-3") &&
    htmlPondok.includes(">Orang Tua<") &&
    htmlPondok.includes(">Kepala Madrasah<") &&
    htmlPondok.includes("Ustadz Kepala Sekolah, M.Pd.") &&
    htmlPondok.includes("NIY. 198501012010") &&
    htmlPondok.includes("https://example.com/ttd-kepsek.png") &&
    htmlPondok.includes(">Pimpinan Pondok<") &&
    htmlPondok.includes("K.H. Pimpinan Pondok, Lc., M.A.") &&
    htmlPondok.includes("NIY. 197801012005") &&
    htmlPondok.includes("https://example.com/ttd-pimpinan.png"),
  "Blok tanda tangan Rapor Pondok sejajar 3 kolom: Orang Tua, Kepala Madrasah, Pimpinan Pondok dengan binding utuh"
);
assert(
  htmlPondok.includes("Tahfidz Al-Qur&#x27;an") &&
    htmlPondok.includes("92") &&
    htmlPondok.includes("Kemajuan Al-Qur&#x27;an") &&
    htmlPondok.includes("Ibadah Harian") &&
    htmlPondok.includes("Adab dan Sikap"),
  "Tabel nilai kepesantrenan dan perkembangan santri dari Musrif tetap utuh"
);

// 3. Fallback when NISN is empty & Pondok without school address fallback
const htmlEmptyNisnPondok = renderToStaticMarkup(
  React.createElement(ERaporPrintable, {
    ...commonProps,
    student: mockStudentNoNisn,
    className: "Kelas VIII-B",
    printConfig: undefined,
    forcedReportType: "PONDOK"
  })
);

console.log("\n3. Fallback Safety (Empty NISN & Unconfigured Pondok):");
assert(!htmlEmptyNisnPondok.includes("STD-KODE-2026-02"), "NIS tidak menggantikan NISN yang kosong");
assert(!htmlEmptyNisnPondok.includes("doc-student-uid-888"), "Doc ID tidak menggantikan NISN yang kosong");
assert(!htmlEmptyNisnPondok.includes("Jl. Sekolah Pendidikan No. 10"), "Rapor Pondok tanpa printConfig tidak memakai alamat sekolah dari identity");
assert(htmlEmptyNisnPondok.includes("VIII-B"), "Prefix 'Kelas ' dinormalisasi bersih menjadi VIII-B");

console.log("\n-----------------------------------------------------------------");
console.log(`TOTAL PASSED: ${passed} | TOTAL FAILED: ${failed}`);
console.log("-----------------------------------------------------------------\n");

if (failed > 0) {
  process.exit(1);
}
