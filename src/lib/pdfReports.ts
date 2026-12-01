import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { apiRequest, formatDateId, formatRupiah } from './api';
import type { Book, LibrarySettings, LibraryVisit, Loan, Member, VisitsListResponse } from '../types';

export type LibraryPdfReportType = 'members' | 'books' | 'loans' | 'returns' | 'visits';

function createLandscapePdf(title: string, subtitle: string, libraryName: string): jsPDF {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(libraryName, 14, 15);

  doc.setFontSize(12);
  doc.setTextColor(29, 78, 216);
  doc.text(title, 14, 22);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(subtitle, 14, 28);

  const printedAt = new Date().toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  doc.text(`Dicetak: ${printedAt}`, 283, 15, { align: 'right' });

  doc.setDrawColor(226, 232, 240);
  doc.line(14, 31, 283, 31);

  return doc;
}

function addPageFooters(doc: jsPDF, libraryName: string): void {
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `${libraryName} · Dokumen Laporan Resmi`,
      14,
      202,
    );
    doc.text(`Halaman ${i} dari ${pageCount}`, 283, 202, { align: 'right' });
  }
}

export function generateMembersPdf(members: Member[], libraryName = 'Perpustakaan Digital Sekolah'): void {
  const maleCount = members.filter((m) => m.gender === 'Laki-laki').length;
  const femaleCount = members.filter((m) => m.gender === 'Perempuan').length;
  const totalUnpaid = members.reduce((acc, m) => acc + (m.unpaid_fines_total ?? 0), 0);

  const doc = createLandscapePdf(
    'Laporan Data Anggota Perpustakaan',
    `Total Anggota: ${members.length} (Laki-laki: ${maleCount} · Perempuan: ${femaleCount}) · Total Tunggakan Denda: ${formatRupiah(totalUnpaid)}`,
    libraryName,
  );

  autoTable(doc, {
    startY: 35,
    head: [[
      'No',
      'Kode Barcode',
      'Nama Lengkap',
      'Jenis Kelamin',
      'Tgl Lahir',
      'Email',
      'No. Telepon',
      'Alamat',
      'Pinjam Aktif',
      'Denda Aktif',
    ]],
    body:
      members.length === 0
        ? [['-', '-', 'Belum ada data anggota terdaftar', '-', '-', '-', '-', '-', '-', '-']]
        : members.map((m, idx) => [
            String(idx + 1),
            m.member_code,
            m.name,
            m.gender,
            formatDateId(m.birth_date),
            m.email,
            m.phone,
            m.address,
            String(m.active_loans_count ?? 0),
            formatRupiah(m.unpaid_fines_total ?? 0),
          ]),
    styles: { fontSize: 8, cellPadding: 2.2, textColor: [30, 41, 59] },
    headStyles: { fillColor: [29, 78, 216], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      1: { cellWidth: 30 },
      8: { halign: 'right', cellWidth: 18 },
      9: { halign: 'right', cellWidth: 26 },
    },
    margin: { left: 14, right: 14, bottom: 16 },
  });

  addPageFooters(doc, libraryName);
  doc.save(`laporan-data-anggota-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function generateBooksPdf(books: Book[], libraryName = 'Perpustakaan Digital Sekolah'): void {
  const totalStock = books.reduce((acc, b) => acc + b.stock_total, 0);
  const availStock = books.reduce((acc, b) => acc + b.stock_available, 0);

  const doc = createLandscapePdf(
    'Laporan Data Koleksi Buku',
    `Total Judul: ${books.length} · Total Stok: ${totalStock} eksemplar · Tersedia: ${availStock} eksemplar`,
    libraryName,
  );

  autoTable(doc, {
    startY: 35,
    head: [[
      'No',
      'Judul Buku',
      'Pengarang',
      'Penerbit',
      'Tahun',
      'ISBN',
      'Kategori',
      'Rak',
      'Stok Total',
      'Tersedia',
    ]],
    body:
      books.length === 0
        ? [['-', 'Belum ada data buku', '-', '-', '-', '-', '-', '-', '-', '-']]
        : books.map((b, idx) => [
            String(idx + 1),
            b.title,
            b.author,
            b.publisher,
            String(b.publish_year),
            b.isbn,
            b.category_name,
            `${b.rack_code}`,
            String(b.stock_total),
            String(b.stock_available),
          ]),
    styles: { fontSize: 8, cellPadding: 2.2, textColor: [30, 41, 59] },
    headStyles: { fillColor: [29, 78, 216], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      4: { halign: 'center', cellWidth: 14 },
      7: { halign: 'center', cellWidth: 16 },
      8: { halign: 'right', cellWidth: 18 },
      9: { halign: 'right', cellWidth: 18 },
    },
    margin: { left: 14, right: 14, bottom: 16 },
  });

  addPageFooters(doc, libraryName);
  doc.save(`laporan-data-buku-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function generateLoansPdf(loans: Loan[], libraryName = 'Perpustakaan Digital Sekolah'): void {
  const flatRows = loans.flatMap((loan) =>
    loan.items.map((item) => ({
      loan,
      item,
    })),
  );
  const activeCount = flatRows.filter((r) => !r.item.returned_at).length;
  const overdueCount = flatRows.filter((r) => !r.item.returned_at && r.item.status === 'Jatuh Tempo').length;

  const doc = createLandscapePdf(
    'Laporan Peminjaman Buku',
    `Total Transaksi: ${loans.length} · Total Item Buku Dipinjam: ${flatRows.length} · Masih Dipinjam: ${activeCount} · Jatuh Tempo: ${overdueCount}`,
    libraryName,
  );

  autoTable(doc, {
    startY: 35,
    head: [[
      'No',
      'Kode Transaksi',
      'Tgl Pinjam',
      'Kode Anggota',
      'Nama Anggota',
      'Judul Buku',
      'Durasi',
      'Jatuh Tempo',
      'Status',
      'Denda',
    ]],
    body:
      flatRows.length === 0
        ? [['-', '-', '-', '-', 'Belum ada transaksi peminjaman', '-', '-', '-', '-', '-']]
        : flatRows.map(({ loan, item }, idx) => [
            String(idx + 1),
            loan.loan_code,
            formatDateId(loan.loan_date),
            loan.member_code,
            loan.member_name,
            item.book_title,
            `${item.duration_days} hr`,
            formatDateId(item.due_date),
            item.status,
            item.fine_amount > 0 ? `${formatRupiah(item.fine_amount)} (${item.fine_status})` : '-',
          ]),
    styles: { fontSize: 8, cellPadding: 2.2, textColor: [30, 41, 59] },
    headStyles: { fillColor: [29, 78, 216], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      6: { halign: 'right', cellWidth: 16 },
      9: { halign: 'right', cellWidth: 32 },
    },
    margin: { left: 14, right: 14, bottom: 16 },
  });

  addPageFooters(doc, libraryName);
  doc.save(`laporan-peminjaman-buku-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function generateReturnsPdf(loans: Loan[], libraryName = 'Perpustakaan Digital Sekolah'): void {
  const returnedRows = loans.flatMap((loan) =>
    loan.items
      .filter((item) => Boolean(item.returned_at))
      .map((item) => ({
        loan,
        item,
      })),
  );

  const lateCount = returnedRows.filter((r) => r.item.fine_amount > 0).length;
  const paidFineSum = returnedRows
    .filter((r) => r.item.fine_status === 'Lunas')
    .reduce((acc, r) => acc + r.item.fine_amount, 0);
  const unpaidFineSum = returnedRows
    .filter((r) => r.item.fine_status === 'Di Denda')
    .reduce((acc, r) => acc + r.item.fine_amount, 0);

  const doc = createLandscapePdf(
    'Laporan Pengembalian Buku',
    `Total Buku Dikembalikan: ${returnedRows.length} · Terlambat/Denda: ${lateCount} · Denda Lunas: ${formatRupiah(paidFineSum)} · Tunggakan: ${formatRupiah(unpaidFineSum)}`,
    libraryName,
  );

  autoTable(doc, {
    startY: 35,
    head: [[
      'No',
      'Kode Transaksi',
      'Kode Anggota',
      'Nama Anggota',
      'Judul Buku',
      'Tgl Pinjam',
      'Jatuh Tempo',
      'Tgl Kembali',
      'Nominal Denda',
      'Status Denda',
    ]],
    body:
      returnedRows.length === 0
        ? [['-', '-', '-', 'Belum ada riwayat pengembalian buku', '-', '-', '-', '-', '-', '-']]
        : returnedRows.map(({ loan, item }, idx) => [
            String(idx + 1),
            loan.loan_code,
            loan.member_code,
            loan.member_name,
            item.book_title,
            formatDateId(loan.loan_date),
            formatDateId(item.due_date),
            item.returned_at ? formatDateId(item.returned_at) : '-',
            item.fine_amount > 0 ? formatRupiah(item.fine_amount) : 'Rp0',
            item.fine_status,
          ]),
    styles: { fontSize: 8, cellPadding: 2.2, textColor: [30, 41, 59] },
    headStyles: { fillColor: [5, 150, 105], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      8: { halign: 'right', cellWidth: 26 },
    },
    margin: { left: 14, right: 14, bottom: 16 },
  });

  addPageFooters(doc, libraryName);
  doc.save(`laporan-pengembalian-buku-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export function generateVisitsPdf(visits: LibraryVisit[], libraryName = 'Perpustakaan Digital Sekolah'): void {
  const memberVisits = visits.filter((v) => v.visitor_type === 'Anggota').length;
  const guestVisits = visits.filter((v) => v.visitor_type !== 'Anggota').length;

  const doc = createLandscapePdf(
    'Laporan Kunjungan Perpustakaan',
    `Total Kunjungan: ${visits.length} (Anggota: ${memberVisits} · Tamu: ${guestVisits})`,
    libraryName,
  );

  autoTable(doc, {
    startY: 35,
    head: [[
      'No',
      'Kode Kunjungan',
      'Tanggal',
      'Waktu',
      'Nama Pengunjung',
      'Tipe',
      'Identitas / Barcode',
      'Tujuan Kunjungan',
      'Catatan',
    ]],
    body:
      visits.length === 0
        ? [['-', '-', '-', '-', 'Belum ada data kunjungan perpustakaan', '-', '-', '-', '-']]
        : visits.map((v, idx) => [
            String(idx + 1),
            v.visit_code,
            formatDateId(v.visit_date),
            (v.check_in_at || '').slice(11, 16) || v.check_in_at || '-',
            v.visitor_name,
            v.visitor_type,
            v.visitor_identifier,
            v.purpose,
            v.notes || '-',
          ]),
    styles: { fontSize: 8, cellPadding: 2.2, textColor: [30, 41, 59] },
    headStyles: { fillColor: [29, 78, 216], textColor: 255, fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      1: { cellWidth: 28 },
      3: { halign: 'center', cellWidth: 18 },
    },
    margin: { left: 14, right: 14, bottom: 16 },
  });

  addPageFooters(doc, libraryName);
  doc.save(`laporan-kunjungan-perpustakaan-${new Date().toISOString().slice(0, 10)}.pdf`);
}

export async function exportLibraryReportPdf(
  reportType: LibraryPdfReportType,
  token: string,
): Promise<void> {
  const settings = await apiRequest<LibrarySettings>('/api/settings', { token }).catch(() => ({
    library_name: 'Perpustakaan Digital Sekolah',
  }));
  const libraryName = settings.library_name || 'Perpustakaan Digital Sekolah';

  if (reportType === 'members') {
    const res = await apiRequest<{ members: Member[] }>('/api/members', { token });
    generateMembersPdf(res.members, libraryName);
    return;
  }

  if (reportType === 'books') {
    const res = await apiRequest<{ books: Book[] }>('/api/books', { token });
    generateBooksPdf(res.books, libraryName);
    return;
  }

  if (reportType === 'visits') {
    const res = await apiRequest<VisitsListResponse>('/api/visits?period=all', { token });
    generateVisitsPdf(res.visits, libraryName);
    return;
  }

  const res = await apiRequest<{ loans: Loan[] }>('/api/loans?filter=all', { token });
  if (reportType === 'loans') {
    generateLoansPdf(res.loans, libraryName);
  } else {
    generateReturnsPdf(res.loans, libraryName);
  }
}
