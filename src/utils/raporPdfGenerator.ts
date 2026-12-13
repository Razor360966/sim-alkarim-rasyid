import { jsPDF } from "jspdf";
import {
  ERaporStudentPrintPayload,
  resolveERaporPaperSpec,
  resolveERaporSheetModel,
  ResolvedERaporSheetModel
} from "../components/ERaporPrintable";
import { buildRaporPdfFilename, RaporPrintScope, RaporType } from "./raporPrintScopeHelper";
import { resolveExtracurricularDisplayGrade } from "./extracurricularHelper";
import { formatReportPlaceAndDate } from "./raporPrintConfigHelper";

export interface RaporPdfStudentFailure {
  studentId: string;
  studentName: string;
  reason: string;
}

export interface RaporPdfBuildResult {
  doc: jsPDF;
  arrayBuffer: ArrayBuffer;
  filename: string;
  pageCount: number;
  renderedCount: number;
  failedStudents: RaporPdfStudentFailure[];
}

interface LoadedImageAsset {
  dataUrl: string;
  format: "PNG" | "JPEG";
  aspectRatio: number;
}

/**
 * Normalizes typography characters so standard jsPDF Helvetica renders crisp Indonesian text
 * without tofu/garbled glyphs.
 */
export function normalizePdfText(raw: string | null | undefined): string {
  return (raw || "")
    .replace(/[\u2018\u2019\u02BC]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u00A0/g, " ")
    .replace(/\r\n/g, "\n")
    .trim();
}

/**
 * Loads an image URL or data URI safely into a PNG/JPEG dataUrl for jsPDF embedding.
 * In Node.js test environments without DOM Image/Canvas, data URIs pass through directly
 * and remote URLs degrade gracefully without throwing.
 */
async function loadSignatureImage(
  url: string | undefined,
  cache: Map<string, LoadedImageAsset | null>
): Promise<LoadedImageAsset | null> {
  const trimmed = (url || "").trim();
  if (!trimmed) return null;
  if (cache.has(trimmed)) return cache.get(trimmed) ?? null;

  // Data URL fast path
  if (trimmed.startsWith("data:image/")) {
    const isPng = /^data:image\/png/i.test(trimmed);
    const isJpeg = /^data:image\/jpe?g/i.test(trimmed);
    if (!isPng && !isJpeg) {
      cache.set(trimmed, null);
      return null;
    }
    if (typeof Image === "undefined") {
      const asset: LoadedImageAsset = {
        dataUrl: trimmed,
        format: isPng ? "PNG" : "JPEG",
        aspectRatio: 2.2
      };
      cache.set(trimmed, asset);
      return asset;
    }
    const asset = await new Promise<LoadedImageAsset | null>((resolve) => {
      const img = new Image();
      img.onload = () => {
        const aspect = img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 2.2;
        resolve({
          dataUrl: trimmed,
          format: isPng ? "PNG" : "JPEG",
          aspectRatio: aspect
        });
      };
      img.onerror = () => resolve(null);
      img.src = trimmed;
      setTimeout(() => resolve(null), 2000);
    });
    cache.set(trimmed, asset);
    return asset;
  }

  // Remote URL path (browser only, CORS-safe)
  if (typeof window === "undefined" || typeof Image === "undefined" || typeof document === "undefined") {
    cache.set(trimmed, null);
    return null;
  }

  const asset = await new Promise<LoadedImageAsset | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const timer = setTimeout(() => resolve(null), 2500);
    img.onload = () => {
      clearTimeout(timer);
      try {
        const canvas = document.createElement("canvas");
        canvas.width = img.naturalWidth || 200;
        canvas.height = img.naturalHeight || 80;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0);
        const pngUrl = canvas.toDataURL("image/png");
        const aspect = canvas.height > 0 ? canvas.width / canvas.height : 2.2;
        resolve({ dataUrl: pngUrl, format: "PNG", aspectRatio: aspect });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = trimmed;
  });

  cache.set(trimmed, asset);
  return asset;
}

/**
 * Renders one student's report sheet onto the active page of a jsPDF document.
 * Mirrors ERaporReportSheet layout, sections, columns, and typography on A4/F4.
 */
async function renderStudentSheetToPdf(
  doc: jsPDF,
  model: ResolvedERaporSheetModel,
  imageCache: Map<string, LoadedImageAsset | null>
): Promise<void> {
  const { paper } = model;
  const pageW = paper.widthMm;
  const pageH = paper.heightMm;
  const marginX = paper.marginLeftRightMm; // 12mm
  const marginTop = paper.marginTopBottomMm; // 10mm
  const marginBottom = paper.marginTopBottomMm; // 10mm
  const contentW = pageW - marginX * 2; // 186mm on A4 portrait
  const maxY = pageH - marginBottom;

  let y = marginTop;

  const ensureSpace = (neededHeight: number) => {
    if (y + neededHeight > maxY) {
      doc.addPage([paper.paperSize === "F4" ? 215 : 210, paper.paperSize === "F4" ? 330 : 297], paper.orientation);
      y = marginTop;
      return true;
    }
    return false;
  };

  // =========================================================================
  // 1. IDENTITAS PESERTA DIDIK (2-COLUMN COMPACT FORMAT, TOP OF PAGE 1)
  // =========================================================================
  const colL1 = marginX; // label left (36mm)
  const colL2 = marginX + 36; // colon left (3mm)
  const colL3 = marginX + 39; // value left (72mm)
  const colR1 = marginX + 114; // label right (31mm)
  const colR2 = marginX + 145; // colon right (3mm)
  const colR3 = marginX + 148; // value right (38mm)
  const leftValW = 72;
  const rightValW = pageW - marginX - colR3;

  const identityRows: Array<{
    lLabel: string;
    lVal: string;
    lBold?: boolean;
    rLabel?: string;
    rVal?: string;
    rBold?: boolean;
  }> = [
    {
      lLabel: "Nama Peserta Didik",
      lVal: normalizePdfText(model.resolvedStudentName).toUpperCase(),
      lBold: true,
      rLabel: "Kelas",
      rVal: normalizePdfText(model.resolvedClassName),
      rBold: true
    },
    {
      lLabel: "NISN",
      lVal: normalizePdfText(model.resolvedNisn),
      lBold: true,
      rLabel: "Semester",
      rVal: normalizePdfText(model.resolvedSemester),
      rBold: true
    },
    {
      lLabel: "Nama Lembaga",
      lVal: normalizePdfText(model.activeInstitutionName),
      lBold: true,
      rLabel: "Tahun Pelajaran",
      rVal: normalizePdfText(model.resolvedAcademicYear),
      rBold: true
    },
    {
      lLabel: "Alamat",
      lVal: normalizePdfText(model.activeInstitutionAddress),
      lBold: false
    }
  ];

  doc.setTextColor(15, 23, 42);
  const idLineH = 4.2;

  for (const row of identityRows) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.8);
    const lLines = doc.splitTextToSize(row.lVal || "-", leftValW);
    const rLines = row.rLabel ? doc.splitTextToSize(row.rVal || "-", rightValW) : [];
    const lineCount = Math.max(1, lLines.length, rLines.length);
    const rowH = lineCount * idLineH;

    doc.setFont("helvetica", "normal");
    doc.text(row.lLabel, colL1, y + 3.2);
    doc.text(":", colL2, y + 3.2);

    doc.setFont("helvetica", row.lBold ? "bold" : "normal");
    doc.text(lLines, colL3, y + 3.2);

    if (row.rLabel) {
      doc.setFont("helvetica", "normal");
      doc.text(row.rLabel, colR1, y + 3.2);
      doc.text(":", colR2, y + 3.2);
      doc.setFont("helvetica", row.rBold ? "bold" : "normal");
      doc.text(rLines, colR3, y + 3.2);
    }

    y += rowH + 0.5;
  }

  y += 3;

  // Helper: Draw Section Title with Bottom Line
  const drawSectionTitle = (title: string) => {
    ensureSpace(14);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(0, 0, 0);
    doc.text(normalizePdfText(title).toUpperCase(), marginX, y + 3.2);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.35);
    doc.line(marginX, y + 4.8, marginX + contentW, y + 4.8);
    y += 6.2;
  };

  // Helper: Draw 4-column score table (No, Mapel, Nilai Akhir, Deskripsi)
  const drawScoreTableHeader = (col2Label: string, col4Label: string) => {
    const w1 = 10;
    const w2 = 48;
    const w3 = 18;
    const w4 = contentW - w1 - w2 - w3;
    const hdrH = 7;

    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.25);
    doc.rect(marginX, y, contentW, hdrH, "FD");
    doc.line(marginX + w1, y, marginX + w1, y + hdrH);
    doc.line(marginX + w1 + w2, y, marginX + w1 + w2, y + hdrH);
    doc.line(marginX + w1 + w2 + w3, y, marginX + w1 + w2 + w3, y + hdrH);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(0, 0, 0);
    doc.text("No", marginX + w1 / 2, y + 4.6, { align: "center" });
    doc.text(col2Label, marginX + w1 + 2, y + 4.6);
    doc.text("Nilai Akhir", marginX + w1 + w2 + w3 / 2, y + 4.6, { align: "center" });
    doc.text(col4Label, marginX + w1 + w2 + w3 + 2, y + 4.6);
    y += hdrH;
  };

  const drawScoreTableRow = (
    noText: string,
    subjectName: string,
    scoreText: string,
    descText: string,
    col2Label: string,
    col4Label: string
  ) => {
    const w1 = 10;
    const w2 = 48;
    const w3 = 18;
    const w4 = contentW - w1 - w2 - w3;
    const padY = 1.8;
    const lineH = 3.7;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.1);
    const subjLines = doc.splitTextToSize(normalizePdfText(subjectName) || "-", w2 - 3.5);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.9);
    const descLines = doc.splitTextToSize(normalizePdfText(descText) || "-", w4 - 3.5);

    const rowH = Math.max(6.8, Math.max(subjLines.length, descLines.length) * lineH + padY * 2);

    if (ensureSpace(rowH)) {
      drawScoreTableHeader(col2Label, col4Label);
    }

    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.25);
    doc.rect(marginX, y, contentW, rowH, "S");
    doc.line(marginX + w1, y, marginX + w1, y + rowH);
    doc.line(marginX + w1 + w2, y, marginX + w1 + w2, y + rowH);
    doc.line(marginX + w1 + w2 + w3, y, marginX + w1 + w2 + w3, y + rowH);

    doc.setTextColor(0, 0, 0);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.1);
    doc.text(noText, marginX + w1 / 2, y + padY + 2.8, { align: "center" });

    doc.setFont("helvetica", "bold");
    doc.text(subjLines, marginX + w1 + 1.8, y + padY + 2.8);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.text(scoreText, marginX + w1 + w2 + w3 / 2, y + padY + 2.8, { align: "center" });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.9);
    doc.text(descLines, marginX + w1 + w2 + w3 + 1.8, y + padY + 2.8);

    y += rowH;
  };

  // =========================================================================
  // MODE 1: RAPOR UMUM / SEKOLAH
  // =========================================================================
  if (!model.isPondokMode) {
    drawSectionTitle("A. Capaian Kompetensi Mata Pelajaran Umum");
    const col2 = "Mata Pelajaran";
    const col4 = "Capaian Kompetensi / Deskripsi Tujuan Pembelajaran";
    drawScoreTableHeader(col2, col4);

    if (model.effectiveUmum.length === 0) {
      doc.setDrawColor(0, 0, 0);
      doc.rect(marginX, y, contentW, 8, "S");
      doc.setFont("helvetica", "italic");
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text("Belum ada data nilai mata pelajaran umum.", marginX + contentW / 2, y + 5, {
        align: "center"
      });
      y += 8;
    } else {
      model.groupA.forEach((item, idx) => {
        const scoreStr =
          item.finalScore !== null && item.finalScore !== undefined ? String(item.finalScore) : "-";
        drawScoreTableRow(
          String(idx + 1),
          item.subjectName,
          scoreStr,
          item.description || "-",
          col2,
          col4
        );
      });

      if (model.groupB.length > 0) {
        if (ensureSpace(7)) {
          drawScoreTableHeader(col2, col4);
        }
        doc.setFillColor(248, 250, 252);
        doc.setDrawColor(0, 0, 0);
        doc.rect(marginX, y, contentW, 6.2, "FD");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        doc.setTextColor(51, 65, 85);
        doc.text("Muatan Lokal & Pilihan", marginX + 2.5, y + 4.3);
        y += 6.2;

        model.groupB.forEach((item, idx) => {
          const scoreStr =
            item.finalScore !== null && item.finalScore !== undefined
              ? String(item.finalScore)
              : "-";
          drawScoreTableRow(
            String(model.groupA.length + idx + 1),
            item.subjectName,
            scoreStr,
            item.description || "-",
            col2,
            col4
          );
        });
      }
    }

    y += 4;

    // B. KEGIATAN EKSTRAKURIKULER
    drawSectionTitle("B. Kegiatan Ekstrakurikuler");
    const ekW1 = 12;
    const ekW3 = 32;
    const ekW2 = contentW - ekW1 - ekW3;

    const drawEkskulHeader = () => {
      doc.setFillColor(241, 245, 249);
      doc.setDrawColor(0, 0, 0);
      doc.setLineWidth(0.25);
      doc.rect(marginX, y, contentW, 6.5, "FD");
      doc.line(marginX + ekW1, y, marginX + ekW1, y + 6.5);
      doc.line(marginX + ekW1 + ekW2, y, marginX + ekW1 + ekW2, y + 6.5);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.1);
      doc.setTextColor(0, 0, 0);
      doc.text("No.", marginX + ekW1 / 2, y + 4.3, { align: "center" });
      doc.text("Jenis Ekstrakurikuler", marginX + ekW1 + 2, y + 4.3);
      doc.text("Nilai", marginX + ekW1 + ekW2 + ekW3 / 2, y + 4.3, { align: "center" });
      y += 6.5;
    };

    drawEkskulHeader();

    if (model.validatedExtracurriculars.length === 0) {
      doc.setDrawColor(0, 0, 0);
      doc.rect(marginX, y, contentW, 7.5, "S");
      doc.setFont("helvetica", "italic");
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      doc.text("Belum mengikuti kegiatan ekstrakurikuler", marginX + contentW / 2, y + 4.8, {
        align: "center"
      });
      y += 7.5;
    } else {
      model.validatedExtracurriculars.forEach((ek, idx) => {
        const title = normalizePdfText(
          ek.extracurricularName || ("name" in ek ? ek.name : undefined) || "Ekstrakurikuler"
        );
        const gradeLabel = normalizePdfText(resolveExtracurricularDisplayGrade(ek));

        doc.setFont("helvetica", "bold");
        doc.setFontSize(8);
        const titleLines = doc.splitTextToSize(title, ekW2 - 3.5);
        const rowH = Math.max(6.5, titleLines.length * 3.7 + 3.4);

        if (ensureSpace(rowH)) {
          drawEkskulHeader();
        }
        doc.setDrawColor(0, 0, 0);
        doc.rect(marginX, y, contentW, rowH, "S");
        doc.line(marginX + ekW1, y, marginX + ekW1, y + rowH);
        doc.line(marginX + ekW1 + ekW2, y, marginX + ekW1 + ekW2, y + rowH);

        doc.setTextColor(0, 0, 0);
        doc.setFont("helvetica", "normal");
        doc.text(String(idx + 1), marginX + ekW1 / 2, y + 4.5, { align: "center" });
        doc.setFont("helvetica", "bold");
        doc.text(titleLines, marginX + ekW1 + 1.8, y + 4.5);
        doc.setFont("helvetica", "bold");
        doc.text(gradeLabel, marginX + ekW1 + ekW2 + ekW3 / 2, y + 4.5, { align: "center" });
        y += rowH;
      });
    }

    y += 4;

    // C & D. KETIDAKHADIRAN & CATATAN WALI KELAS (Side-by-side)
    const gap = 3.5;
    const leftBoxW = Math.round((contentW - gap) * 0.34);
    const rightBoxW = contentW - gap - leftBoxW;
    const noteText = model.resolvedHomeroomNote
      ? normalizePdfText(model.resolvedHomeroomNote)
      : "Belum ada catatan wali kelas.";
    doc.setFont("helvetica", model.resolvedHomeroomNote ? "normal" : "italic");
    doc.setFontSize(8);
    const noteLines = doc.splitTextToSize(noteText, rightBoxW - 6);
    const cdBoxH = Math.max(23, noteLines.length * 3.8 + 10.5);

    ensureSpace(cdBoxH + 2);

    // Box C: Ketidakhadiran
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.25);
    doc.rect(marginX, y, leftBoxW, cdBoxH, "S");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(0, 0, 0);
    doc.text("C. KETIDAKHADIRAN", marginX + 2.5, y + 4.6);
    doc.line(marginX + 2.5, y + 5.8, marginX + leftBoxW - 2.5, y + 5.8);

    const attItems = [
      ["Sakit:", "0 Hari"],
      ["Izin:", "0 Hari"],
      ["Tanpa Keterangan:", "0 Hari"]
    ];
    let attY = y + 10.2;
    for (const [lbl, val] of attItems) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.text(lbl, marginX + 2.5, attY);
      doc.setFont("helvetica", "bold");
      doc.text(val, marginX + leftBoxW - 2.5, attY, { align: "right" });
      attY += 4.4;
    }

    // Box D: Catatan Wali Kelas
    const rx = marginX + leftBoxW + gap;
    doc.rect(rx, y, rightBoxW, cdBoxH, "S");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.text("D. CATATAN WALI KELAS", rx + 2.5, y + 4.6);
    doc.line(rx + 2.5, y + 5.8, rx + rightBoxW - 2.5, y + 5.8);

    doc.setFont("helvetica", model.resolvedHomeroomNote ? "normal" : "italic");
    doc.setFontSize(8);
    doc.setTextColor(model.resolvedHomeroomNote ? 15 : 100, model.resolvedHomeroomNote ? 23 : 116, model.resolvedHomeroomNote ? 42 : 139);
    doc.text(noteLines, rx + 2.5, y + 10);

    y += cdBoxH + 4;

    // E. CATATAN ORANG TUA / WALI SANTRI
    const parentBoxH = 22;
    ensureSpace(parentBoxH + 2);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.25);
    doc.rect(marginX, y, contentW, parentBoxH, "S");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(0, 0, 0);
    doc.text("E. CATATAN ORANG TUA / WALI SANTRI", marginX + 2.5, y + 4.6);
    doc.line(marginX + 2.5, y + 5.8, marginX + contentW - 2.5, y + 5.8);

    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    for (let li = 1; li <= 3; li++) {
      const ly = y + 5.8 + li * 4.8;
      doc.line(marginX + 3, ly, marginX + contentW - 3, ly);
    }

    y += parentBoxH + 5;

    // F. TANDA TANGAN RAPOR SEKOLAH (3 COLUMNS)
    const sigBlockH = 34;
    ensureSpace(sigBlockH);

    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.line(marginX, y, marginX + contentW, y);
    y += 4;

    const sigColW = contentW / 3;
    const c1 = marginX + sigColW * 0.5;
    const c2 = marginX + sigColW * 1.5;
    const c3 = marginX + sigColW * 2.5;

    doc.setTextColor(0, 0, 0);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.2);
    doc.text("Mengetahui,", c1, y, { align: "center" });
    doc.text(
      normalizePdfText(formatReportPlaceAndDate(model.reportPlace, model.printDate)),
      c2,
      y,
      { align: "center" }
    );
    doc.text("Mengetahui,", c3, y, { align: "center" });

    doc.setFont("helvetica", "bold");
    doc.text("Orang Tua / Wali Santri", c1, y + 4.2, { align: "center" });
    doc.text(`Wali Kelas ${normalizePdfText(model.resolvedClassName)}`, c2, y + 4.2, {
      align: "center"
    });
    doc.text("Kepala Sekolah", c3, y + 4.2, { align: "center" });

    // Optional Homeroom & Headmaster signature images
    const [homeroomSig, headSig] = await Promise.all([
      loadSignatureImage(model.homeroomSignatureUrl, imageCache),
      loadSignatureImage(model.headmasterSignatureUrl, imageCache)
    ]);

    const drawUmumSigImg = (asset: LoadedImageAsset | null, centerX: number) => {
      if (!asset) return;
      const maxImgH = 12;
      const maxImgW = 34;
      let drawH = maxImgH;
      let drawW = drawH * asset.aspectRatio;
      if (drawW > maxImgW) {
        drawW = maxImgW;
        drawH = drawW / asset.aspectRatio;
      }
      try {
        doc.addImage(
          asset.dataUrl,
          asset.format,
          centerX - drawW / 2,
          y + 6 + (maxImgH - drawH) / 2,
          drawW,
          drawH
        );
      } catch {
        // Safe fallback if image data cannot be decoded by jsPDF
      }
    };

    drawUmumSigImg(homeroomSig, c2);
    drawUmumSigImg(headSig, c3);

    const nameY = y + 22;
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.25);
    doc.line(c1 - 18, nameY, c1 + 18, nameY);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text("(Tanda Tangan & Nama Terang)", c1, nameY + 3.5, { align: "center" });

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(0, 0, 0);
    const hrName = normalizePdfText(model.homeroomTeacherName);
    doc.text(hrName, c2, nameY, { align: "center" });
    const hrNameW = Math.min(sigColW - 6, doc.getTextWidth(hrName));
    doc.line(c2 - hrNameW / 2, nameY + 0.8, c2 + hrNameW / 2, nameY + 0.8);
    if (model.homeroomNipNiy) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.2);
      doc.setTextColor(100, 116, 139);
      doc.text(normalizePdfText(model.homeroomNipNiy), c2, nameY + 3.8, { align: "center" });
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(0, 0, 0);
    const hmName = normalizePdfText(model.headmasterName);
    doc.text(hmName, c3, nameY, { align: "center" });
    const hmNameW = Math.min(sigColW - 6, doc.getTextWidth(hmName));
    doc.line(c3 - hmNameW / 2, nameY + 0.8, c3 + hmNameW / 2, nameY + 0.8);
    if (model.headmasterNipNiy) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.2);
      doc.setTextColor(100, 116, 139);
      doc.text(normalizePdfText(model.headmasterNipNiy), c3, nameY + 3.8, {
        align: "center"
      });
    }

    return;
  }

  // =========================================================================
  // MODE 2: RAPOR PONDOK / PESANTREN
  // =========================================================================
  drawSectionTitle("A. Capaian Mata Pelajaran Kepesantrenan");
  const col2 = "Mata Pelajaran Kepesantrenan";
  const col4 = "Ketercapaian Kompetensi Santri";
  drawScoreTableHeader(col2, col4);

  if (model.effectivePondok.length === 0) {
    doc.setDrawColor(0, 0, 0);
    doc.rect(marginX, y, contentW, 8, "S");
    doc.setFont("helvetica", "italic");
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text("Belum ada data nilai mata pelajaran kepesantrenan.", marginX + contentW / 2, y + 5, {
      align: "center"
    });
    y += 8;
  } else {
    model.effectivePondok.forEach((item, idx) => {
      const scoreVal =
        item.finalScore !== null && item.finalScore !== undefined
          ? item.finalScore
          : item.score !== null && item.score !== undefined
          ? item.score
          : null;
      drawScoreTableRow(
        String(idx + 1),
        item.subjectName,
        scoreVal !== null ? String(scoreVal) : "-",
        item.ketercapaian || item.description || "-",
        col2,
        col4
      );
    });
  }

  y += 5;

  // B. PERKEMBANGAN SANTRI SELAMA DI PESANTREN (3 BARIS TETAP)
  ensureSpace(26);
  drawSectionTitle("B. PERKEMBANGAN SANTRI SELAMA DI PESANTREN");
  const pW1 = 10;
  const pW2 = 48;
  const pW3 = contentW - pW1 - pW2;

  const drawMusrifHeader = () => {
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.25);
    doc.rect(marginX, y, contentW, 6.8, "FD");
    doc.line(marginX + pW1, y, marginX + pW1, y + 6.8);
    doc.line(marginX + pW1 + pW2, y, marginX + pW1 + pW2, y + 6.8);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.1);
    doc.setTextColor(0, 0, 0);
    doc.text("No.", marginX + pW1 / 2, y + 4.5, { align: "center" });
    doc.text("Aspek Perkembangan", marginX + pW1 + 2, y + 4.5);
    doc.text("Capaian dan Deskripsi Perkembangan", marginX + pW1 + pW2 + 2, y + 4.5);
    y += 6.8;
  };

  drawMusrifHeader();

  const quranParts: string[] = [];
  if (model.quranTahfidz) {
    quranParts.push(`Capaian Hafalan / Tahfidz: ${normalizePdfText(model.quranTahfidz)}`);
  }
  if (model.quranTilawah) {
    quranParts.push(`Kemampuan Baca / Tilawah: ${normalizePdfText(model.quranTilawah)}`);
  }
  if (model.quranText) {
    quranParts.push(normalizePdfText(model.quranText));
  }
  const quranCombined =
    quranParts.length > 0 ? quranParts.join("\n") : "Belum ada catatan perkembangan dari Musrif.";

  const musrifRows: Array<{ no: string; aspect: string; text: string; isEmpty: boolean }> = [
    {
      no: "1",
      aspect: "Kemajuan Al-Qur'an",
      text: quranCombined,
      isEmpty: quranParts.length === 0
    },
    {
      no: "2",
      aspect: "Ibadah Harian",
      text: model.worshipText
        ? normalizePdfText(model.worshipText)
        : "Belum ada catatan perkembangan dari Musrif.",
      isEmpty: !model.worshipText
    },
    {
      no: "3",
      aspect: "Adab dan Sikap",
      text: model.attitudeText
        ? normalizePdfText(model.attitudeText)
        : "Belum ada catatan perkembangan dari Musrif.",
      isEmpty: !model.attitudeText
    }
  ];

  for (const mRow of musrifRows) {
    doc.setFont("helvetica", mRow.isEmpty ? "italic" : "normal");
    doc.setFontSize(7.9);
    const lines = doc.splitTextToSize(mRow.text, pW3 - 3.5);
    const rowH = Math.max(8, lines.length * 3.8 + 4);
    if (ensureSpace(rowH)) {
      drawMusrifHeader();
    }

    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.25);
    doc.rect(marginX, y, contentW, rowH, "S");
    doc.line(marginX + pW1, y, marginX + pW1, y + rowH);
    doc.line(marginX + pW1 + pW2, y, marginX + pW1 + pW2, y + rowH);

    doc.setTextColor(0, 0, 0);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.1);
    doc.text(mRow.no, marginX + pW1 / 2, y + 4.8, { align: "center" });
    doc.text(mRow.aspect, marginX + pW1 + 1.8, y + 4.8);

    doc.setFont("helvetica", mRow.isEmpty ? "italic" : "normal");
    doc.setFontSize(7.9);
    doc.setTextColor(mRow.isEmpty ? 100 : 15, mRow.isEmpty ? 116 : 23, mRow.isEmpty ? 139 : 42);
    doc.text(lines, marginX + pW1 + pW2 + 1.8, y + 4.8);

    y += rowH;
  }

  y += 6;

  // C. TANDA TANGAN RAPOR PONDOK (3 KOLOM SEJAJAR: ORANG TUA, KEPALA MADRASAH, PIMPINAN PONDOK)
  const hasPondokDate = Boolean(model.printDate && model.printDate.trim());
  const pondokSigH = hasPondokDate ? 38 : 34;
  ensureSpace(pondokSigH);

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.line(marginX, y, marginX + contentW, y);
  y += 4;

  const sigColW = contentW / 3;
  const c1 = marginX + sigColW * 0.5;
  const c2 = marginX + sigColW * 1.5;
  const c3 = marginX + sigColW * 2.5;

  doc.setTextColor(0, 0, 0);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.2);
  if (hasPondokDate) {
    const pondokPlaceDate = normalizePdfText(
      formatReportPlaceAndDate(model.reportPlace, model.printDate)
    );
    if (pondokPlaceDate) {
      doc.text(pondokPlaceDate, c3, y, { align: "center" });
      y += 4.2;
    }
  }
  doc.text("Mengetahui,", c1, y, { align: "center" });
  doc.text("Mengetahui,", c2, y, { align: "center" });
  doc.text("Mengesahkan,", c3, y, { align: "center" });

  doc.setFont("helvetica", "bold");
  doc.text("Orang Tua", c1, y + 4.2, { align: "center" });
  doc.text("Kepala Madrasah", c2, y + 4.2, { align: "center" });
  doc.text(normalizePdfText(model.pimpinanPondokTitle || "Pimpinan Pondok"), c3, y + 4.2, {
    align: "center"
  });

  const [headSig, pimpinanSig] = await Promise.all([
    loadSignatureImage(model.headmasterSignatureUrl, imageCache),
    loadSignatureImage(model.pimpinanPondokSignatureUrl, imageCache)
  ]);

  const drawSigImg = (asset: LoadedImageAsset | null, centerX: number) => {
    if (!asset) return;
    const maxImgH = 12;
    const maxImgW = 34;
    let drawH = maxImgH;
    let drawW = drawH * asset.aspectRatio;
    if (drawW > maxImgW) {
      drawW = maxImgW;
      drawH = drawW / asset.aspectRatio;
    }
    try {
      doc.addImage(
        asset.dataUrl,
        asset.format,
        centerX - drawW / 2,
        y + 6 + (maxImgH - drawH) / 2,
        drawW,
        drawH
      );
    } catch {
      // Safe fallback
    }
  };

  drawSigImg(headSig, c2);
  drawSigImg(pimpinanSig, c3);

  const nameY = y + 22;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.25);
  doc.line(c1 - 18, nameY, c1 + 18, nameY);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(100, 116, 139);
  doc.text("(Tanda Tangan & Nama Terang)", c1, nameY + 3.5, { align: "center" });

  // Kepala Madrasah
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.2);
  doc.setTextColor(0, 0, 0);
  const kmName = normalizePdfText(model.headmasterName);
  doc.text(kmName, c2, nameY, { align: "center" });
  const kmW = Math.min(sigColW - 6, doc.getTextWidth(kmName));
  doc.line(c2 - kmW / 2, nameY + 0.8, c2 + kmW / 2, nameY + 0.8);
  if (model.headmasterNipNiy) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(normalizePdfText(model.headmasterNipNiy), c2, nameY + 3.8, {
      align: "center"
    });
  }

  // Pimpinan Pondok
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.2);
  doc.setTextColor(0, 0, 0);
  const ppName = normalizePdfText(
    model.pimpinanPondokName || "........................................"
  );
  doc.text(ppName, c3, nameY, { align: "center" });
  const ppW = Math.min(sigColW - 6, doc.getTextWidth(ppName));
  doc.line(c3 - ppW / 2, nameY + 0.8, c3 + ppW / 2, nameY + 0.8);
  if (model.pimpinanPondokNipNiy) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(normalizePdfText(model.pimpinanPondokNipNiy), c3, nameY + 3.8, {
      align: "center"
    });
  }
}

/**
 * Builds a single or multi-student merged A4/F4 PDF document using existing jsPDF.
 * - Uses the exact same resolveERaporSheetModel SSOT as preview & direct print
 * - Each student starts on a fresh page with zero trailing blank pages
 * - Yields periodically to keep UI responsive during 30+ student bulk generation
 * - Explicitly reports any failed students instead of silently skipping them
 */
export async function buildRaporPdfDocument(params: {
  reports: ERaporStudentPrintPayload[];
  reportType: RaporType;
  scope: RaporPrintScope;
  className: string;
  semester: string;
  academicYear: string;
  onProgress?: (current: number, total: number, currentStudentName: string) => void;
}): Promise<RaporPdfBuildResult> {
  const { reports, reportType, scope, className, semester, academicYear, onProgress } = params;
  if (!reports || reports.length === 0) {
    throw new Error("Tidak ada data rapor siswa yang dapat dibuat menjadi PDF.");
  }

  const firstPayload = reports[0];
  const paper = resolveERaporPaperSpec(firstPayload.printConfig, reportType);
  const baseFormat: [number, number] =
    paper.paperSize === "F4" ? [215, 330] : [210, 297];

  const doc = new jsPDF({
    orientation: paper.orientation === "landscape" ? "l" : "p",
    unit: "mm",
    format: baseFormat,
    compress: true
  });

  const imageCache = new Map<string, LoadedImageAsset | null>();
  const failedStudents: RaporPdfStudentFailure[] = [];
  let renderedCount = 0;

  for (let i = 0; i < reports.length; i++) {
    const payload = reports[i];
    const studentName = payload.student?.name || `Santri ${i + 1}`;
    const studentId = payload.student?.id || `unknown-${i}`;

    onProgress?.(i + 1, reports.length, studentName);

    try {
      const model = resolveERaporSheetModel(payload, reportType);
      if (!model) {
        failedStudents.push({
          studentId,
          studentName,
          reason: "Data siswa kosong atau tidak valid."
        });
        continue;
      }

      if (renderedCount > 0) {
        doc.addPage(baseFormat, paper.orientation === "landscape" ? "l" : "p");
      }

      await renderStudentSheetToPdf(doc, model, imageCache);
      renderedCount++;

      // Yield to browser event loop every 3 students so progress updates smoothly for 30+ students
      if (typeof window !== "undefined" && (i + 1) % 3 === 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    } catch (err: any) {
      failedStudents.push({
        studentId,
        studentName,
        reason: err?.message || "Terjadi kesalahan saat merender halaman PDF."
      });
    }
  }

  if (renderedCount === 0) {
    throw new Error("Seluruh dokumen rapor gagal dirender menjadi PDF.");
  }

  const filename = buildRaporPdfFilename({
    reportType,
    scope,
    className,
    semester,
    academicYear,
    studentName: scope === "SINGLE" ? reports[0]?.student?.name : undefined
  });

  const arrayBuffer = doc.output("arraybuffer");

  return {
    doc,
    arrayBuffer,
    filename,
    pageCount: doc.getNumberOfPages(),
    renderedCount,
    failedStudents
  };
}

/**
 * Generates and downloads the single or merged bulk A4/F4 PDF file in the browser.
 */
export async function downloadRaporPdf(params: {
  reports: ERaporStudentPrintPayload[];
  reportType: RaporType;
  scope: RaporPrintScope;
  className: string;
  semester: string;
  academicYear: string;
  onProgress?: (current: number, total: number, currentStudentName: string) => void;
}): Promise<RaporPdfBuildResult> {
  const result = await buildRaporPdfDocument(params);
  result.doc.save(result.filename);
  return result;
}
